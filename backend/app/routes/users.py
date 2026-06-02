import time

from fastapi import APIRouter, Depends

from app.auth.deps import get_current_user
from app.db import get_db

router = APIRouter(prefix="/api", tags=["users"])

ONLINE_THRESHOLD_SECONDS = 30
OLLAMA_USER_ID = 1


@router.get("/users")
def list_users(current_user=Depends(get_current_user)):
    db = get_db()
    try:
        rows = db.execute("SELECT id, username, last_seen FROM users").fetchall()
    finally:
        db.close()

    now = int(time.time())
    users = []
    for row in rows:
        online = (
            True  # ollama always online
            if row["id"] == OLLAMA_USER_ID
            else (now - row["last_seen"]) < ONLINE_THRESHOLD_SECONDS
        )
        users.append({
            "id": row["id"],
            "username": row["username"],
            "online": online,
        })

    return users


@router.get("/me")
def get_me(current_user=Depends(get_current_user)):
    return {
        "id": current_user["id"],
        "username": current_user["username"],
    }
