import time
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, UploadFile

from app.auth.deps import get_current_user
from app.config import MAX_UPLOAD_BYTES, UPLOAD_DIR
from app.db import get_db

router = APIRouter(prefix="/api", tags=["users"])

ONLINE_THRESHOLD_SECONDS = 30
OLLAMA_USER_ID = 1


@router.get("/users")
def list_users(current_user=Depends(get_current_user)):
    db = get_db()
    try:
        rows = db.execute("SELECT id, username, last_seen, avatar_file_id FROM users").fetchall()
    finally:
        db.close()

    now = int(time.time())
    users = []
    for row in rows:
        online = (
            True
            if row["id"] == OLLAMA_USER_ID
            else (now - row["last_seen"]) < ONLINE_THRESHOLD_SECONDS
        )
        users.append({
            "id": row["id"],
            "username": row["username"],
            "online": online,
            "avatar_url": f"/api/files/{row['avatar_file_id']}" if row["avatar_file_id"] else None,
        })

    return users


@router.get("/me")
def get_me(current_user=Depends(get_current_user)):
    db = get_db()
    try:
        row = db.execute(
            "SELECT id, username, avatar_file_id FROM users WHERE id=?",
            (current_user["id"],),
        ).fetchone()
    finally:
        db.close()
    return {
        "id": row["id"],
        "username": row["username"],
        "avatar_url": f"/api/files/{row['avatar_file_id']}" if row["avatar_file_id"] else None,
    }


@router.post("/users/me/avatar")
async def upload_avatar(file: UploadFile, current_user=Depends(get_current_user)):
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=415, detail="Images only")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large")

    suffix = Path(file.filename or "").suffix or ".jpg"
    storage_name = f"{uuid.uuid4().hex}{suffix}"
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    (UPLOAD_DIR / storage_name).write_bytes(data)

    now = int(time.time())
    db = get_db()
    try:
        with db:
            cursor = db.execute(
                "INSERT INTO files (uploader_id, original_name, storage_path, mime, size_bytes, created_at) VALUES (?,?,?,?,?,?)",
                (current_user["id"], file.filename or storage_name, storage_name, file.content_type, len(data), now),
            )
            file_id = cursor.lastrowid
            db.execute("UPDATE users SET avatar_file_id=? WHERE id=?", (file_id, current_user["id"]))
    finally:
        db.close()

    return {"avatar_url": f"/api/files/{file_id}"}
