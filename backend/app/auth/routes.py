import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from slowapi import Limiter
from slowapi.util import get_remote_address
from jose import JWTError
from passlib.context import CryptContext
from pydantic import BaseModel

from app.auth.deps import get_current_user
from app.auth.jwt_utils import create_access_token, create_refresh_token, decode_token
from app.config import REFRESH_TOKEN_EXPIRE_DAYS
from app.db import get_db

router = APIRouter(prefix="/api/auth", tags=["auth"])
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
limiter = Limiter(key_func=get_remote_address)

REFRESH_COOKIE = "refresh_token"


class AuthRequest(BaseModel):
    username: str
    password: str


def _set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE,
        value=token,
        httponly=True,
        secure=False,       # set True in production (requires HTTPS)
        samesite="strict",
        path="/api/auth/refresh",
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(key=REFRESH_COOKIE, path="/api/auth/refresh")


def _issue_tokens(user_id: int, response: Response) -> dict:
    access_token = create_access_token(user_id)
    refresh_token, jti = create_refresh_token(user_id)

    now = int(time.time())
    db = get_db()
    try:
        with db:
            db.execute(
                "INSERT INTO refresh_tokens (jti, user_id, expires_at, created_at) VALUES (?,?,?,?)",
                (jti, user_id, now + REFRESH_TOKEN_EXPIRE_DAYS * 86400, now),
            )
    finally:
        db.close()

    _set_refresh_cookie(response, refresh_token)
    return {"access_token": access_token, "token_type": "bearer"}


@router.post("/signup", status_code=status.HTTP_201_CREATED)
def signup(body: AuthRequest, response: Response):
    db = get_db()
    try:
        existing = db.execute("SELECT id FROM users WHERE username=?", (body.username,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="Username already taken")

        password_hash = pwd_context.hash(body.password)
        now = int(time.time())
        with db:
            cursor = db.execute(
                "INSERT INTO users (username, password_hash, created_at, last_seen) VALUES (?,?,?,?)",
                (body.username, password_hash, now, now),
            )
            user_id = cursor.lastrowid
    finally:
        db.close()

    return _issue_tokens(user_id, response)


@router.post("/login")
@limiter.limit("5/minute")
def login(body: AuthRequest, response: Response, request: Request):
    db = get_db()
    try:
        user = db.execute("SELECT * FROM users WHERE username=?", (body.username,)).fetchone()
    finally:
        db.close()

    if user is None or not pwd_context.verify(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    return _issue_tokens(user["id"], response)


@router.post("/refresh")
def refresh(request: Request, response: Response):
    token = request.cookies.get(REFRESH_COOKIE)
    if not token:
        raise HTTPException(status_code=401, detail="No refresh token")

    credentials_exception = HTTPException(status_code=401, detail="Invalid refresh token")

    try:
        payload = decode_token(token)
    except JWTError:
        raise credentials_exception

    if payload.get("type") != "refresh":
        raise credentials_exception

    jti = payload.get("jti")
    user_id = payload.get("sub")
    if not jti or not user_id:
        raise credentials_exception

    db = get_db()
    try:
        row = db.execute("SELECT * FROM refresh_tokens WHERE jti=?", (jti,)).fetchone()
        if row is None:
            raise credentials_exception

        if row["revoked"]:
            # reuse detected — mass revoke all user tokens
            with db:
                db.execute("UPDATE refresh_tokens SET revoked=1 WHERE user_id=?", (int(user_id),))
            _clear_refresh_cookie(response)
            raise HTTPException(status_code=401, detail="Refresh token reuse detected")

        # issue new tokens
        access_token = create_access_token(int(user_id))
        new_refresh_token, new_jti = create_refresh_token(int(user_id))
        now = int(time.time())

        with db:
            db.execute(
                "UPDATE refresh_tokens SET revoked=1, replaced_by=? WHERE jti=?",
                (new_jti, jti),
            )
            db.execute(
                "INSERT INTO refresh_tokens (jti, user_id, expires_at, created_at) VALUES (?,?,?,?)",
                (new_jti, int(user_id), now + REFRESH_TOKEN_EXPIRE_DAYS * 86400, now),
            )
    finally:
        db.close()

    _set_refresh_cookie(response, new_refresh_token)
    return {"access_token": access_token, "token_type": "bearer"}


@router.post("/logout")
def logout(response: Response, user=Depends(get_current_user), request: Request = None):
    token = request.cookies.get(REFRESH_COOKIE) if request else None
    if token:
        try:
            payload = decode_token(token)
            jti = payload.get("jti")
            if jti:
                db = get_db()
                try:
                    with db:
                        db.execute("UPDATE refresh_tokens SET revoked=1 WHERE jti=?", (jti,))
                finally:
                    db.close()
        except JWTError:
            pass

    _clear_refresh_cookie(response)
    return {"detail": "Logged out"}
