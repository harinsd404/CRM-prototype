import re
import shutil
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from sqlalchemy import func, select, update

from app.config import settings
from app.core.db import Run, session_scope
from app.core.profile import uses_fold_photos
from app.core.state import RunInput, RunState

_RUN_ID = re.compile(r"^[\w-]+$")
UPLOAD_NAME = re.compile(r"^[0-9a-f]{32}\.(png|jpg|jpeg|webp)$")
IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")
EXTRA_PREFIX = "extra_"  # 실행 폴더의 추가 제품 사진 이름: extra_1.png, extra_2.jpg …


def run_dir(run_id: str) -> Path:
    if not _RUN_ID.match(run_id):
        raise ValueError(f"잘못된 run id: {run_id}")
    return settings.data_dir / run_id


def default_product_image(role: str) -> Path | None:
    return next(
        (path for suffix in IMAGE_SUFFIXES if (path := settings.product_image_dir / f"{role}{suffix}").exists()),
        None,
    )


def product_image_dir(run_id: str) -> Path:
    """이 실행이 쓰는 공식 제품 사진 폴더. 이 기능 전에 만든 실행은 폴더가 없어 기본 사진을 쓴다."""
    folder = run_dir(run_id) / "product"
    return folder if folder.is_dir() else settings.product_image_dir


def upload_path(name: str) -> Path:
    """올린 사진(data/uploads/{name})의 경로. 템플릿 사진도 올린 사진과 같은 곳에 둔다."""
    if not UPLOAD_NAME.match(name) or not (settings.upload_dir / name).exists():
        raise ValueError(f"올린 제품 사진을 찾을 수 없습니다: {name}")
    return settings.upload_dir / name


def save_as_upload(source: Path) -> str:
    """파일을 올린 사진 폴더에 새 이름으로 복사하고 그 이름을 돌려준다 (템플릿 사진으로 쓸 때)."""
    suffix = ".jpg" if source.suffix.lower() == ".jpeg" else source.suffix.lower()
    name = f"{uuid4().hex}{suffix}"
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, settings.upload_dir / name)
    return name


def run_product_images_as_uploads(run: RunState) -> tuple[dict[str, str], list[str]]:
    """실행에 복사해 둔 제품 사진을 올린 사진으로 다시 복사한다 (실행을 템플릿으로 저장할 때).
    돌려주는 값은 RunInput.product_images / extra_product_images와 같은 모양."""
    folder = product_image_dir(run.id)
    images: dict[str, str] = {}
    for role in run.input.product_profile.slot_labels():
        if source := next((folder / f"{role}{s}" for s in IMAGE_SUFFIXES if (folder / f"{role}{s}").exists()), None):
            images[role] = save_as_upload(source)
    extras = sorted(
        (p for p in folder.glob(f"{EXTRA_PREFIX}*") if p.suffix.lower() in IMAGE_SUFFIXES),
        key=lambda p: int(p.stem.removeprefix(EXTRA_PREFIX)) if p.stem.removeprefix(EXTRA_PREFIX).isdigit() else 0,
    )
    return images, [save_as_upload(p) for p in extras]


def _copy_product_images(run_input: RunInput, folder: Path) -> None:
    """입력 화면에서 고른 제품 사진(기본·올린 사진·추가 사진)을 실행 폴더로 복사한다. 지운 자리는 복사하지 않는다.
    나중에 기본 사진을 바꾸거나 올린 사진을 지워도 이 실행의 결과는 그대로 다시 만들 수 있다."""
    upload = upload_path

    sources: dict[str, Path] = {}
    fold_photos = uses_fold_photos(run_input.profile)
    for role in run_input.product_profile.slot_labels():
        # 적지 않은 자리 = assets/product 기본 사진 (Fold 프로필일 때만). 템플릿·AI 생성은 모든 자리를 적는다
        choice = run_input.product_images.get(role, "")
        if choice is None:
            continue
        if choice:
            sources[role] = upload(choice)
        elif fold_photos and (default := default_product_image(role)):
            sources[role] = default
    for i, name in enumerate(run_input.extra_product_images, start=1):
        sources[f"{EXTRA_PREFIX}{i}"] = upload(name)
    folder.mkdir(parents=True, exist_ok=True)
    for role, source in sources.items():
        shutil.copyfile(source, folder / f"{role}{source.suffix.lower()}")


def create_run(run_input: RunInput, user_id: int) -> RunState:
    now = datetime.now()
    run = RunState(
        id=f"{now:%Y%m%d-%H%M%S}-{uuid4().hex[:6]}",
        created_at=now,
        updated_at=now,
        input=run_input,
    )
    _copy_product_images(run_input, run_dir(run.id) / "product")
    with session_scope() as db:
        db.add(
            Run(
                id=run.id,
                user_id=user_id,
                template_id=run_input.template_id,
                persona=run_input.persona,
                product_name=run_input.product_name,
                state=run.model_dump_json(),
                created_at=run.created_at,
                updated_at=run.updated_at,
            )
        )
    return run


class RunConflict(Exception):
    """같은 실행을 동시에 고치는 요청이 계속 겹쳐 저장하지 못했다."""


_MUTATE_ATTEMPTS = 20


def _load_versioned(run_id: str) -> tuple[RunState, int] | None:
    with session_scope() as db:
        row = db.get(Run, run_id)
        if row is None:
            return None
        return RunState.model_validate_json(row.state), row.version


def _save_if_unchanged(run: RunState, version: int) -> bool:
    """읽은 뒤 아무도 쓰지 않았을 때만(version이 그대로일 때만) 쓴다. 한 문장이라 SQLite에서 원자적이다."""
    run.updated_at = datetime.now()
    with session_scope() as db:
        result = db.execute(
            update(Run)
            .where(Run.id == run.id, Run.version == version)
            .values(
                state=run.model_dump_json(),
                persona=run.input.persona,
                product_name=run.input.product_name,
                template_id=run.input.template_id,
                updated_at=run.updated_at,
                version=version + 1,
            )
        )
        return result.rowcount == 1  # type: ignore[attr-defined]


def mutate_run(run_id: str, change: Callable[[RunState], None]) -> RunState:
    """최신 상태를 다시 읽어 change로 고치고 저장한다. 오래 걸리는 생성이 들고 있던 옛 상태로
    그 사이의 선택·수정을 덮어쓰지 않게, 실행 상태를 쓰는 곳은 모두 이것을 쓴다. change가 예외를 내면 저장하지 않는다.

    잠금 없이 실행별 version으로 맞춘다(낙관적 잠금): 읽은 뒤 다른 쓰기가 먼저 저장했으면 다시 읽어 change를 다시 적용한다.
    그래서 change는 여러 번 불려도 되게(읽은 상태만 보고 결정하게) 쓴다. 다른 실행끼리는 서로 기다리지 않는다."""
    for _ in range(_MUTATE_ATTEMPTS):
        loaded = _load_versioned(run_id)
        if loaded is None:
            raise ValueError(f"DB에 없는 실행입니다: {run_id}")
        run, version = loaded
        change(run)
        if _save_if_unchanged(run, version):
            return run
    raise RunConflict(f"같은 실행을 동시에 고치는 요청이 많아 저장하지 못했습니다: {run_id}")


JOB_INTERRUPTED = "서버가 다시 시작되어 작업이 중단되었습니다. 다시 생성해 주세요."


def clear_unfinished_jobs() -> int:
    """서버를 시작할 때: 지난번에 돌다가 서버가 꺼져 끝나지 못한 작업을 실패로 표시하고, 만드는 중 표시(pending)를 지운다.
    그대로 두면 화면이 끝나지 않는 작업을 계속 기다린다. 작업 잠금은 run.job 하나라 이것으로 모두 풀린다."""
    with session_scope() as db:
        # JSON 안의 값으로 찾는다 (직렬화 모양에 기대는 문자열 검색은 공백·순서가 바뀌면 깨진다)
        ids = list(db.scalars(select(Run.id).where(func.json_type(Run.state, "$.job") == "object")))

    cleared = 0
    for run_id in ids:
        interrupted = False

        def interrupt(run: RunState) -> None:
            nonlocal interrupted
            interrupted = False  # 다시 적용될 수 있어서 매번 새로 정한다
            if run.job is None or run.job.error:
                return
            run.job = run.job.model_copy(update={"error": JOB_INTERRUPTED})
            for step in run.steps.values():
                for slot in step.slots.values():
                    slot.pending = 0
            interrupted = True

        mutate_run(run_id, interrupt)
        cleared += interrupted
    return cleared


def load_run(run_id: str, user_id: int | None = None) -> RunState | None:
    """user_id를 주면 그 사용자의 실행일 때만 돌려준다."""
    with session_scope() as db:
        row = db.get(Run, run_id)
        if row is None or (user_id is not None and row.user_id != user_id):
            return None
        return RunState.model_validate_json(row.state)


def list_runs(user_id: int) -> list[RunState]:
    """최근에 고친 순서."""
    with session_scope() as db:
        rows = db.scalars(select(Run).where(Run.user_id == user_id).order_by(Run.updated_at.desc()))
        return [RunState.model_validate_json(row.state) for row in rows]
