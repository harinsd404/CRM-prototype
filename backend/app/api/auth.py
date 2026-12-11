from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from app.config import settings
from app.core import auth, login_guard
from app.core.db import User

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    username: str
    password: str


class Me(BaseModel):
    username: str


def current_user(request: Request) -> User:
    user = auth.user_from_token(request.cookies.get(auth.SESSION_COOKIE))
    if user is None:
        raise HTTPException(401, "로그인이 필요합니다.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def client_ip(request: Request) -> str | None:
    if settings.is_prod and (ip := request.headers.get("cf-connecting-ip")):
        return ip.strip()
    return None


@router.post("/login", response_model=Me)
def login(body: LoginRequest, request: Request, response: Response) -> Me:
    username = body.username.strip()
    ip = client_ip(request)
    stamp = login_guard.reserve(username, ip)
    token = auth.login(username, body.password)
    if token is None:
        raise HTTPException(401, "아이디 또는 비밀번호가 맞지 않습니다.")
    login_guard.release(username, ip, stamp)
    response.set_cookie(
        auth.SESSION_COOKIE,
        token,
        max_age=auth.SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=settings.is_prod,
        path="/",
    )
    return Me(username=username)


@router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, bool]:
    auth.logout(request.cookies.get(auth.SESSION_COOKIE))
    response.delete_cookie(auth.SESSION_COOKIE, path="/", httponly=True, samesite="lax", secure=settings.is_prod)
    return {"ok": True}


@router.get("/me", response_model=Me)
def get_me(user: CurrentUser) -> Me:
    return Me(username=user.username)
