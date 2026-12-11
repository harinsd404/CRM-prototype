import threading
import time
from collections import defaultdict, deque

from app.config import settings
from app.core.errors import AppError


class TooManyAttempts(AppError):
    status = 429


_attempts: defaultdict[str, deque[float]] = defaultdict(deque)
_lock = threading.Lock()


def _keys(username: str, ip: str | None) -> list[tuple[str, int]]:
    user = username.lower()
    if ip is None:
        return [(f"user:{user}", settings.login_attempts_per_user)]
    return [(f"user:{user}@{ip}", settings.login_attempts_per_user), (f"ip:{ip}", settings.login_attempts_per_ip)]


def _prune(now: float) -> None:
    window = settings.login_window_minutes * 60
    for key in list(_attempts):
        times = _attempts[key]
        while times and now - times[0] > window:
            times.popleft()
        if not times:
            del _attempts[key]


def reserve(username: str, ip: str | None) -> float:
    now = time.monotonic()
    keys = _keys(username, ip)
    with _lock:
        _prune(now)
        for key, limit in keys:
            times = _attempts.get(key)
            if times and len(times) >= limit:
                wait = int(settings.login_window_minutes * 60 - (now - times[0])) + 1
                raise TooManyAttempts(f"로그인 시도가 너무 많습니다. {wait}초 뒤 다시 시도해 주세요.")
        for key, _ in keys:
            _attempts[key].append(now)
    return now


def release(username: str, ip: str | None, stamp: float) -> None:
    with _lock:
        for key, _ in _keys(username, ip):
            times = _attempts.get(key)
            if times and stamp in times:
                times.remove(stamp)
        user_key = _keys(username, ip)[0][0]
        _attempts.pop(user_key, None)


def reset() -> None:
    with _lock:
        _attempts.clear()
