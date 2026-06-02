import time
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status
from fastapi.responses import FileResponse

from app.auth.deps import get_current_user
from app.config import MAX_UPLOAD_BYTES, UPLOAD_DIR
from app.db import get_db

router = APIRouter(prefix="/api", tags=["files"])


@router.post("/files", status_code=status.HTTP_201_CREATED)
async def upload_file(file: UploadFile, current_user=Depends(get_current_user)):
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large")

    suffix = Path(file.filename or "").suffix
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
    finally:
        db.close()

    return {
        "id": file_id,
        "original_name": file.filename,
        "mime": file.content_type,
        "size_bytes": len(data),
    }


@router.get("/files/{file_id}")
def serve_file(file_id: int):
    db = get_db()
    try:
        row = db.execute("SELECT * FROM files WHERE id=?", (file_id,)).fetchone()
    finally:
        db.close()

    if row is None:
        raise HTTPException(status_code=404, detail="File not found")

    path = UPLOAD_DIR / row["storage_path"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="File not found on disk")

    return FileResponse(
        path=str(path),
        media_type=row["mime"] or "application/octet-stream",
        filename=row["original_name"],
    )
