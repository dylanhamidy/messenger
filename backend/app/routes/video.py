import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

router = APIRouter(prefix="/api/video", tags=["video"])

MEDIA_DIR = Path(__file__).parent.parent.parent / "media"
CHUNK = 1024 * 1024  # 1 MB

# Fixed epoch — all clients compute (now - _stream_start) % duration to get current position.
# Mirrors HW4: server streams continuously, late joiners enter at current broadcast point.
_stream_start: float = time.time()


@router.get("/sync")
def video_sync():
    """Return stream epoch so clients can seek to the current broadcast position."""
    return {"stream_start": _stream_start}


@router.get("/{filename}")
async def stream_video(filename: str, request: Request):
    # prevent path traversal
    safe = (MEDIA_DIR / filename).resolve()
    if not str(safe).startswith(str(MEDIA_DIR.resolve())):
        raise HTTPException(status_code=400)
    if not safe.exists():
        raise HTTPException(status_code=404, detail="Video not found")

    file_size = safe.stat().st_size
    range_header = request.headers.get("range")

    if range_header:
        start, end = 0, file_size - 1
        try:
            unit, ranges = range_header.split("=")
            s, e = ranges.split("-")
            start = int(s)
            end = int(e) if e else file_size - 1
        except Exception:
            raise HTTPException(status_code=416)

        if start >= file_size or end >= file_size or start > end:
            raise HTTPException(status_code=416)

        length = end - start + 1

        def iterate():
            with open(safe, "rb") as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    data = f.read(min(CHUNK, remaining))
                    if not data:
                        break
                    remaining -= len(data)
                    yield data

        return StreamingResponse(
            iterate(),
            status_code=206,
            media_type="video/mp4",
            headers={
                "Content-Range": f"bytes {start}-{end}/{file_size}",
                "Content-Length": str(length),
                "Accept-Ranges": "bytes",
            },
        )

    def iterate_full():
        with open(safe, "rb") as f:
            while chunk := f.read(CHUNK):
                yield chunk

    return StreamingResponse(
        iterate_full(),
        status_code=200,
        media_type="video/mp4",
        headers={
            "Content-Length": str(file_size),
            "Accept-Ranges": "bytes",
        },
    )
