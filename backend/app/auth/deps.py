import time

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError

from app.auth.jwt_utils import decode_token
from app.db import get_db

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


def get_current_user(token: str = Depends(oauth2_scheme)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = decode_token(token)
    except JWTError:
        raise credentials_exception

    if payload.get("type") != "access":
        raise credentials_exception

    user_id = payload.get("sub")
    if user_id is None:
        raise credentials_exception

    now = int(time.time())
    db = get_db()
    try:
        with db:
            db.execute("UPDATE users SET last_seen=? WHERE id=?", (now, int(user_id)))
        user = db.execute("SELECT * FROM users WHERE id=?", (int(user_id),)).fetchone()
    finally:
        db.close()

    if user is None:
        raise credentials_exception

    return user
