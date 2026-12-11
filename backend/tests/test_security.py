import hashlib
import io
import secrets
from datetime import datetime, timedelta

import pytest
from conftest import PASSWORD, complete_run
from PIL import Image
from sqlalchemy import select

from app.config import settings
from app.core import auth
from app.core.db import LoginSession, User, init_db, session_scope


def _png(size: tuple[int, int] = (8, 8)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, "white").save(buffer, "PNG")
    return buffer.getvalue()


def test_session_token_is_stored_hashed(client):
    token = client.cookies.get(auth.SESSION_COOKIE)
    assert token
    with session_scope() as db:
        tokens = set(db.scalars(select(LoginSession.token)))
    assert token not in tokens
    assert hashlib.sha256(token.encode()).hexdigest() in tokens


def test_plain_tokens_are_migrated(anon_client):
    auth.set_user("legacy", PASSWORD)
    token = secrets.token_urlsafe(32)
    with session_scope() as db:
        user = db.scalar(select(User).where(User.username == "legacy"))
        assert user is not None
        db.add(LoginSession(token=token, user_id=user.id, expires_at=datetime.now() + timedelta(days=1)))
    init_db()
    anon_client.cookies.set(auth.SESSION_COOKIE, token)
    assert anon_client.get("/api/auth/me").json()["username"] == "legacy"


def test_password_change_ends_sessions(client):
    assert client.get("/api/auth/me").status_code == 200
    auth.set_user("tester", PASSWORD)
    assert client.get("/api/auth/me").status_code == 401


def test_short_password_is_rejected():
    with pytest.raises(auth.WeakPassword):
        auth.set_user("short", "123456789")


def test_legacy_hash_is_upgraded(anon_client):
    auth.set_user("old-hash", PASSWORD)
    salt = secrets.token_bytes(16)
    legacy = f"scrypt${salt.hex()}${hashlib.scrypt(PASSWORD.encode(), salt=salt, n=2**14, r=8, p=1).hex()}"
    with session_scope() as db:
        user = db.scalar(select(User).where(User.username == "old-hash"))
        assert user is not None
        user.password_hash = legacy
    r = anon_client.post("/api/auth/login", json={"username": "old-hash", "password": PASSWORD})
    assert r.status_code == 200
    with session_scope() as db:
        stored = db.scalar(select(User.password_hash).where(User.username == "old-hash"))
    assert stored and not auth.needs_rehash(stored)


def test_login_attempts_are_limited(anon_client, monkeypatch):
    monkeypatch.setattr(settings, "login_attempts_per_user", 3)
    auth.set_user("limited", PASSWORD)
    for _ in range(3):
        r = anon_client.post("/api/auth/login", json={"username": "limited", "password": "wrong-password"})
        assert r.status_code == 401
    r = anon_client.post("/api/auth/login", json={"username": "limited", "password": PASSWORD})
    assert r.status_code == 429
    assert "로그인 시도가 너무 많습니다" in r.json()["detail"]


def test_login_success_clears_failures(anon_client, monkeypatch):
    monkeypatch.setattr(settings, "login_attempts_per_user", 3)
    auth.set_user("forgetful", PASSWORD)
    for _ in range(2):
        anon_client.post("/api/auth/login", json={"username": "forgetful", "password": "wrong-password"})
    assert anon_client.post("/api/auth/login", json={"username": "forgetful", "password": PASSWORD}).status_code == 200
    for _ in range(2):
        anon_client.post("/api/auth/login", json={"username": "forgetful", "password": "wrong-password"})
    assert anon_client.post("/api/auth/login", json={"username": "forgetful", "password": PASSWORD}).status_code == 200


def test_preview_has_csp_and_security_headers(client):
    run = complete_run(client)
    r = client.get(f"/api/runs/{run['id']}/preview")
    assert r.status_code == 200
    csp = r.headers["content-security-policy"]
    assert "default-src 'none'" in csp and "script-src" not in csp
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "SAMEORIGIN"


def test_upload_checks_content(client):
    ok = client.post("/api/uploads", content=_png(), headers={"content-type": "image/png"})
    assert ok.status_code == 200 and ok.json()["name"].endswith(".png")
    fake = client.post("/api/uploads", content=b"<html><script>x</script></html>", headers={"content-type": "image/png"})
    assert fake.status_code == 415


def test_upload_size_is_limited(client, monkeypatch):
    monkeypatch.setattr(settings, "upload_max_mb", 0.001)
    r = client.post("/api/uploads", content=_png((200, 200)) + b"\0" * 2048, headers={"content-type": "image/png"})
    assert r.status_code == 413


def test_upload_pixel_limit(client, monkeypatch):
    monkeypatch.setattr(settings, "upload_max_pixels", 100)
    r = client.post("/api/uploads", content=_png((20, 20)), headers={"content-type": "image/png"})
    assert r.status_code == 415


def test_upload_rejects_truncated_image(client):
    buffer = io.BytesIO()
    Image.effect_noise((64, 64), 40).convert("RGB").save(buffer, "JPEG")
    data = buffer.getvalue()
    r = client.post("/api/uploads", content=data[: len(data) // 2], headers={"content-type": "image/jpeg"})
    assert r.status_code == 415


def test_forwarded_ip_is_not_trusted_in_dev(anon_client, monkeypatch):
    monkeypatch.setattr(settings, "login_attempts_per_user", 2)
    auth.set_user("spoofed", PASSWORD)
    for i in range(2):
        anon_client.post(
            "/api/auth/login",
            json={"username": "spoofed", "password": "wrong-password"},
            headers={"x-forwarded-for": f"10.0.0.{i}", "cf-connecting-ip": f"10.0.1.{i}"},
        )
    r = anon_client.post("/api/auth/login", json={"username": "spoofed", "password": PASSWORD}, headers={"cf-connecting-ip": "10.0.9.9"})
    assert r.status_code == 429


def test_parallel_attempts_are_counted(monkeypatch):
    from app.core import login_guard

    monkeypatch.setattr(settings, "login_attempts_per_user", 3)
    for _ in range(3):
        login_guard.reserve("racer", None)
    with pytest.raises(login_guard.TooManyAttempts):
        login_guard.reserve("racer", None)
