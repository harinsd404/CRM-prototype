import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from sqlalchemy import delete, select

from app.core.db import LoginSession, User, session_scope

SESSION_COOKIE = "crm_session"
SESSION_DAYS = 14
MIN_PASSWORD = 10
_SCRYPT = {"n": 2**15, "r": 8, "p": 1}
_LEGACY_SCRYPT = {"n": 2**14, "r": 8, "p": 1}
_MAXMEM = 64 * 1024 * 1024


class WeakPassword(ValueError):
    pass


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=_MAXMEM)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, **_SCRYPT)
    return f"scrypt${_SCRYPT['n']}${_SCRYPT['r']}${_SCRYPT['p']}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    parts = stored.split("$")
    if parts[0] != "scrypt":
        return False
    try:
        if len(parts) == 3:
            params, salt, digest = _LEGACY_SCRYPT, parts[1], parts[2]
        elif len(parts) == 6:
            params, salt, digest = {"n": int(parts[1]), "r": int(parts[2]), "p": int(parts[3])}, parts[4], parts[5]
        else:
            return False
        actual = _scrypt(password, bytes.fromhex(salt), **params)
    except ValueError:
        return False
    return hmac.compare_digest(actual.hex(), digest)


def needs_rehash(stored: str) -> bool:
    return not stored.startswith(f"scrypt${_SCRYPT['n']}${_SCRYPT['r']}${_SCRYPT['p']}$")


_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def check_password_strength(password: str) -> None:
    if len(password) < MIN_PASSWORD:
        raise WeakPassword(f"비밀번호는 {MIN_PASSWORD}자 이상이어야 합니다.")


def set_user(username: str, password: str) -> bool:
    check_password_strength(password)
    with session_scope() as db:
        user = db.scalar(select(User).where(User.username == username))
        if user:
            user.password_hash = hash_password(password)
            db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
            return False
        db.add(User(username=username, password_hash=hash_password(password)))
        return True


def login(username: str, password: str) -> str | None:
    with session_scope() as db:
        user = db.scalar(select(User).where(User.username == username))
        valid = verify_password(password, user.password_hash if user else _DUMMY_HASH)
        if user is None or not valid:
            return None
        if needs_rehash(user.password_hash):
            user.password_hash = hash_password(password)
        token = secrets.token_urlsafe(32)
        now = datetime.now()
        db.add(LoginSession(token=token_hash(token), user_id=user.id, expires_at=now + timedelta(days=SESSION_DAYS)))
        db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
        return token


def user_from_token(token: str | None) -> User | None:
    if not token:
        return None
    with session_scope() as db:
        session = db.get(LoginSession, token_hash(token))
        if session is None or session.expires_at < datetime.now():
            return None
        return db.get(User, session.user_id)


def logout(token: str | None) -> None:
    if token:
        with session_scope() as db:
            db.execute(delete(LoginSession).where(LoginSession.token == token_hash(token)))
