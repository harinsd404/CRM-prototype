"""생성 요청 폭주 방지: 연타·여러 탭·반복 호출(루프)·비용 누적을 서버에서 막는다.

화면의 버튼 잠금은 새로고침, 다른 탭, 스크립트에는 효과가 없어서 서버에도 둔다.
"""

import json
import logging
import os
import tempfile
import threading
import time
from collections import defaultdict, deque
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from pathlib import Path

from fastapi import HTTPException

from app.config import settings

_busy_runs: set[str] = set()
_generate_times: defaultdict[int | None, deque[float]] = defaultdict(deque)  # 사용자별 (user_id를 안 넘기면 None 하나로 공용)
_rate_lock = threading.Lock()
_usage_lock = threading.Lock()
logger = logging.getLogger(__name__)


def lock_run(run_id: str) -> None:
    """한 실행에서는 생성을 한 번에 하나만. 동시에 두 개가 돌면 호출이 두 배가 되고 진행 상태도 서로 덮어쓴다.
    백그라운드 작업은 요청이 끝난 뒤에도 돌므로 작업이 끝날 때 unlock_run으로 푼다."""
    if run_id in _busy_runs:
        raise HTTPException(409, "이 실행은 이미 생성 중입니다. 끝난 뒤 다시 시도해 주세요.")
    _busy_runs.add(run_id)


def unlock_run(run_id: str) -> None:
    _busy_runs.discard(run_id)


@contextmanager
def run_lock(run_id: str) -> Iterator[None]:
    lock_run(run_id)
    try:
        yield
    finally:
        unlock_run(run_id)


def check_generate_rate(user_id: int | None = None) -> None:
    """최근 1분 동안의 생성 요청 수를 센다. 반복 호출 버그나 스크립트 루프를 끊기 위한 상한.
    user_id를 주면 사용자별로 세고, 안 주면 서버 전체가 하나를 나눠 쓴다."""
    now = time.monotonic()
    with _rate_lock:
        times = _generate_times[user_id]
        while times and now - times[0] > 60:
            times.popleft()
        if len(times) >= settings.generate_limit_per_minute:
            wait = int(60 - (now - times[0])) + 1
            raise HTTPException(
                429,
                f"생성 요청이 너무 많습니다 (1분에 {settings.generate_limit_per_minute}회). {wait}초 뒤 다시 시도해 주세요.",
            )
        times.append(now)


# 하루 이미지 사용량은 서버를 다시 켜도 유지되도록 파일에 둔다 (data/usage.json)
def _usage_path() -> Path:
    return settings.data_dir.parent / "usage.json"


class UsageFileError(Exception):
    """usage.json이 깨져 오늘 사용량을 알 수 없다."""


def _read_usage() -> int:
    """오늘 사용한 장 수. 파일이 없으면 0, 깨져 있으면 UsageFileError (0으로 보면 한도가 리셋된다)."""
    try:
        usage = json.loads(_usage_path().read_text(encoding="utf-8"))
        return int(usage["images"]) if usage.get("date") == date.today().isoformat() else 0
    except FileNotFoundError:
        return 0
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:  # JSONDecodeError는 ValueError
        raise UsageFileError(str(exc)) from exc


def images_used_today() -> int:
    """깨진 파일은 한도를 다 쓴 것으로 본다 (실패 시 닫힘)."""
    try:
        return _read_usage()
    except UsageFileError:
        logger.error("이미지 사용량 파일을 읽을 수 없어 한도를 다 쓴 것으로 처리합니다: %s", _usage_path(), exc_info=True)
        return settings.image_daily_limit


def check_image_budget(needed: int) -> None:
    """이번 요청에 필요한 장 수가 오늘 남은 한도 안인지 생성 전에 확인한다 (비용이 드는 vertex만)."""
    if settings.image_provider != "vertex":
        return
    try:
        used = _read_usage()
    except UsageFileError:
        logger.error("이미지 사용량 파일을 읽을 수 없습니다: %s", _usage_path(), exc_info=True)
        raise HTTPException(
            503,
            "이미지 사용량 기록 파일이 손상되어 비용 한도를 확인할 수 없습니다. 관리자에게 data/usage.json 확인을 요청해 주세요.",
        ) from None
    if used + needed > settings.image_daily_limit:
        raise HTTPException(
            429,
            f"오늘 이미지 생성 한도를 넘습니다 (사용 {used}장 + 이번 {needed}장 > 한도 {settings.image_daily_limit}장). "
            "IMAGE_PROVIDER=pool로 미리 저장한 이미지를 쓰거나 IMAGE_DAILY_LIMIT을 조정해 주세요.",
        )


def count_image_call() -> None:
    """이미지 모델이 응답한 호출마다 센다 (다시 생성·재시도도 포함, 429 거절은 제외).
    읽고-더하고-쓰기를 잠금 안에서 하고, 임시 파일에 쓴 뒤 바꿔치기해 쓰다 죽어도 파일이 잘리지 않는다."""
    path = _usage_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with _usage_lock:
        try:
            used = _read_usage()
        except UsageFileError:
            # 이미 과금된 호출이라 예외로 생성을 끊지 않는다. 대신 한도를 다 쓴 것으로 기록해 이후 호출을 막는다
            logger.error("이미지 사용량 파일이 손상되어 한도를 다 쓴 것으로 기록합니다: %s", path, exc_info=True)
            used = settings.image_daily_limit - 1
        usage = {"date": date.today().isoformat(), "images": used + 1}
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix="usage.", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(json.dumps(usage))
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
