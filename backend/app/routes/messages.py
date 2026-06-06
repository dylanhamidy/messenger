import asyncio
import time
from collections import defaultdict
from typing import List, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from app.auth.deps import get_current_user
from app.config import OLLAMA_URL
from app.db import get_db
from app.ws.manager import manager

router = APIRouter(prefix="/api", tags=["messages"])

MESSAGE_PAGE_SIZE = 50
OLLAMA_USER_ID = 1
OLLAMA_MODEL = "llama3.2:3b"
CONTEXT_SIZE = 10


class DMRequest(BaseModel):
    target_user_id: int


class GroupRequest(BaseModel):
    name: str
    member_ids: List[int]


class SendMessageRequest(BaseModel):
    content: Optional[str] = None
    file_id: Optional[int] = None


class ReactionRequest(BaseModel):
    emoji: str


async def _ollama_reply(room_id: int) -> None:
    db = get_db()
    try:
        rows = db.execute(
            """
            SELECT u.username, m.content
            FROM messages m
            JOIN users u ON u.id = m.sender_id
            WHERE m.room_id = ? AND m.content IS NOT NULL
            ORDER BY m.id DESC LIMIT ?
            """,
            (room_id, CONTEXT_SIZE),
        ).fetchall()
    finally:
        db.close()

    context = "\n".join(
        f"{row['username']}: {row['content']}" for row in reversed(rows)
    )
    prompt = (
        "You are a helpful assistant inside a chat app. "
        "Reply concisely (1-3 sentences).\n\n"
        f"{context}\nollama:"
    )

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                f"{OLLAMA_URL}/api/generate",
                json={"model": OLLAMA_MODEL, "prompt": prompt, "stream": False},
            )
            resp.raise_for_status()
            reply_text = resp.json().get("response", "").strip()
    except Exception:
        reply_text = "Sorry, I'm having trouble responding right now."

    if not reply_text:
        return

    now = int(time.time())
    db = get_db()
    try:
        with db:
            cursor = db.execute(
                "INSERT INTO messages (room_id, sender_id, content, file_id, created_at) VALUES (?,?,?,?,?)",
                (room_id, OLLAMA_USER_ID, reply_text, None, now),
            )
            msg_id = cursor.lastrowid
    finally:
        db.close()

    await manager.broadcast(room_id, {
        "id": msg_id,
        "room_id": room_id,
        "sender_id": OLLAMA_USER_ID,
        "sender_name": "ollama",
        "content": reply_text,
        "file_id": None,
        "file_name": None,
        "file_mime": None,
        "file_size": None,
        "created_at": now,
        "reactions": [],
    })


def _assert_member(db, room_id: int, user_id: int):
    row = db.execute(
        "SELECT 1 FROM room_members WHERE room_id=? AND user_id=?",
        (room_id, user_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=403, detail="Not a member of this room")


def _fetch_reactions(db, msg_ids: list) -> dict:
    if not msg_ids:
        return {}
    placeholders = ",".join("?" * len(msg_ids))
    rows = db.execute(
        f"SELECT message_id, emoji, user_id FROM reactions WHERE message_id IN ({placeholders})",
        msg_ids,
    ).fetchall()
    result: dict = defaultdict(list)
    for r in rows:
        result[r["message_id"]].append({"emoji": r["emoji"], "user_id": r["user_id"]})
    return result


def _row_to_msg(row, reactions_map: dict, room_id: int) -> dict:
    return {
        "id": row["id"],
        "room_id": room_id,
        "sender_id": row["sender_id"],
        "sender_name": row["sender_name"],
        "content": row["content"],
        "file_id": row["file_id"],
        "file_name": row["file_name"],
        "file_mime": row["file_mime"],
        "file_size": row["file_size"],
        "created_at": row["created_at"],
        "reactions": reactions_map.get(row["id"], []),
    }


MESSAGE_SELECT = """
    SELECT m.id, m.sender_id, u.username AS sender_name,
           m.content, m.file_id, m.created_at,
           f.original_name AS file_name, f.mime AS file_mime, f.size_bytes AS file_size
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN files f ON f.id = m.file_id
"""


@router.post("/rooms/dm", status_code=status.HTTP_201_CREATED)
def create_or_get_dm(body: DMRequest, current_user=Depends(get_current_user)):
    me = current_user["id"]
    other = body.target_user_id

    if me == other:
        raise HTTPException(status_code=400, detail="Cannot DM yourself")

    db = get_db()
    try:
        existing = db.execute(
            """
            SELECT r.id FROM rooms r
            JOIN room_members a ON a.room_id = r.id AND a.user_id = ?
            JOIN room_members b ON b.room_id = r.id AND b.user_id = ?
            WHERE r.type = 'dm'
            LIMIT 1
            """,
            (me, other),
        ).fetchone()

        if existing:
            return {"room_id": existing["id"], "created": False}

        target = db.execute("SELECT id FROM users WHERE id=?", (other,)).fetchone()
        if target is None:
            raise HTTPException(status_code=404, detail="Target user not found")

        now = int(time.time())
        with db:
            cursor = db.execute(
                "INSERT INTO rooms (type, created_by, created_at) VALUES ('dm', ?, ?)",
                (me, now),
            )
            room_id = cursor.lastrowid
            db.execute(
                "INSERT INTO room_members (room_id, user_id, joined_at) VALUES (?,?,?)",
                (room_id, me, now),
            )
            db.execute(
                "INSERT INTO room_members (room_id, user_id, joined_at) VALUES (?,?,?)",
                (room_id, other, now),
            )
    finally:
        db.close()

    return {"room_id": room_id, "created": True}


@router.post("/rooms/group", status_code=status.HTTP_201_CREATED)
def create_group(body: GroupRequest, current_user=Depends(get_current_user)):
    me = current_user["id"]

    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Group name required")

    member_ids = list({me, *body.member_ids})

    db = get_db()
    try:
        now = int(time.time())
        with db:
            cursor = db.execute(
                "INSERT INTO rooms (type, name, created_by, created_at) VALUES ('group', ?, ?, ?)",
                (body.name.strip(), me, now),
            )
            room_id = cursor.lastrowid
            db.executemany(
                "INSERT INTO room_members (room_id, user_id, joined_at) VALUES (?,?,?)",
                [(room_id, uid, now) for uid in member_ids],
            )
    finally:
        db.close()

    return {"room_id": room_id}


@router.get("/rooms")
def list_rooms(current_user=Depends(get_current_user)):
    me = current_user["id"]
    db = get_db()
    try:
        rows = db.execute(
            """
            SELECT r.id, r.type, r.name, r.created_at,
                   m.last_read_msg_id,
                   u.username AS dm_username,
                   (SELECT COUNT(*) FROM messages msg
                    WHERE msg.room_id = r.id AND msg.id > m.last_read_msg_id) AS unread_count
            FROM rooms r
            JOIN room_members m ON m.room_id = r.id AND m.user_id = ?
            LEFT JOIN room_members om ON om.room_id = r.id AND om.user_id != ? AND r.type = 'dm'
            LEFT JOIN users u ON u.id = om.user_id
            ORDER BY r.created_at DESC
            """,
            (me, me),
        ).fetchall()
    finally:
        db.close()

    return [
        {
            "id": row["id"],
            "type": row["type"],
            "name": row["dm_username"] if row["type"] == "dm" else row["name"],
            "created_at": row["created_at"],
            "last_read_msg_id": row["last_read_msg_id"],
            "unread_count": row["unread_count"] or 0,
        }
        for row in rows
    ]


@router.get("/rooms/{room_id}/members")
def get_room_members(room_id: int, current_user=Depends(get_current_user)):
    me = current_user["id"]
    db = get_db()
    try:
        _assert_member(db, room_id, me)
        rows = db.execute(
            """
            SELECT u.id, u.username, u.last_seen, rm.last_read_msg_id
            FROM room_members rm
            JOIN users u ON u.id = rm.user_id
            WHERE rm.room_id = ?
            ORDER BY u.username
            """,
            (room_id,),
        ).fetchall()
    finally:
        db.close()

    now = int(time.time())
    return [
        {
            "id": row["id"],
            "username": row["username"],
            "online": row["id"] == 1 or (now - row["last_seen"]) < 30,
            "last_read_msg_id": row["last_read_msg_id"] or 0,
        }
        for row in rows
    ]


@router.get("/rooms/{room_id}/messages")
def get_messages(
    room_id: int,
    before: int = 0,
    current_user=Depends(get_current_user),
):
    me = current_user["id"]
    db = get_db()
    try:
        _assert_member(db, room_id, me)

        if before:
            rows = db.execute(
                MESSAGE_SELECT + "WHERE m.room_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?",
                (room_id, before, MESSAGE_PAGE_SIZE),
            ).fetchall()
        else:
            rows = db.execute(
                MESSAGE_SELECT + "WHERE m.room_id = ? ORDER BY m.id DESC LIMIT ?",
                (room_id, MESSAGE_PAGE_SIZE),
            ).fetchall()

        msg_ids = [row["id"] for row in rows]
        reactions = _fetch_reactions(db, msg_ids)
    finally:
        db.close()

    return list(reversed([_row_to_msg(row, reactions, room_id) for row in rows]))


@router.get("/rooms/{room_id}/search")
def search_messages(
    room_id: int,
    q: str = Query(..., min_length=1),
    current_user=Depends(get_current_user),
):
    me = current_user["id"]
    db = get_db()
    try:
        _assert_member(db, room_id, me)
        rows = db.execute(
            """
            SELECT m.id, m.sender_id, u.username AS sender_name,
                   m.content, m.file_id, m.created_at,
                   f.original_name AS file_name, f.mime AS file_mime, f.size_bytes AS file_size
            FROM messages_fts
            JOIN messages m ON m.id = messages_fts.rowid
            JOIN users u ON u.id = m.sender_id
            LEFT JOIN files f ON f.id = m.file_id
            WHERE messages_fts MATCH ? AND m.room_id = ?
            ORDER BY m.id DESC
            LIMIT 50
            """,
            (q, room_id),
        ).fetchall()
        msg_ids = [row["id"] for row in rows]
        reactions = _fetch_reactions(db, msg_ids)
    finally:
        db.close()

    return [_row_to_msg(row, reactions, room_id) for row in rows]


@router.post("/rooms/{room_id}/messages", status_code=status.HTTP_201_CREATED)
async def send_message(
    room_id: int,
    body: SendMessageRequest,
    current_user=Depends(get_current_user),
):
    me = current_user["id"]

    if not body.content and body.file_id is None:
        raise HTTPException(status_code=400, detail="Message must have content or file")

    db = get_db()
    try:
        _assert_member(db, room_id, me)

        file_name = file_mime = None
        file_size = None
        if body.file_id:
            frow = db.execute(
                "SELECT original_name, mime, size_bytes FROM files WHERE id=?", (body.file_id,)
            ).fetchone()
            if frow:
                file_name = frow["original_name"]
                file_mime = frow["mime"]
                file_size = frow["size_bytes"]

        now = int(time.time())
        with db:
            cursor = db.execute(
                "INSERT INTO messages (room_id, sender_id, content, file_id, created_at) VALUES (?,?,?,?,?)",
                (room_id, me, body.content or None, body.file_id, now),
            )
            msg_id = cursor.lastrowid
    finally:
        db.close()

    msg = {
        "id": msg_id,
        "room_id": room_id,
        "sender_id": me,
        "sender_name": current_user["username"],
        "content": body.content or None,
        "file_id": body.file_id,
        "file_name": file_name,
        "file_mime": file_mime,
        "file_size": file_size,
        "created_at": now,
        "reactions": [],
    }

    await manager.broadcast(room_id, msg)

    if me != OLLAMA_USER_ID:
        db = get_db()
        try:
            ollama_present = db.execute(
                "SELECT 1 FROM room_members WHERE room_id=? AND user_id=?",
                (room_id, OLLAMA_USER_ID),
            ).fetchone()
        finally:
            db.close()
        if ollama_present:
            asyncio.create_task(_ollama_reply(room_id))

    return msg


@router.post("/messages/{message_id}/reactions", status_code=status.HTTP_201_CREATED)
async def add_reaction(
    message_id: int,
    body: ReactionRequest,
    current_user=Depends(get_current_user),
):
    me = current_user["id"]
    if not body.emoji:
        raise HTTPException(status_code=400)

    db = get_db()
    try:
        msg_row = db.execute("SELECT room_id FROM messages WHERE id=?", (message_id,)).fetchone()
        if not msg_row:
            raise HTTPException(status_code=404)
        room_id = msg_row["room_id"]
        _assert_member(db, room_id, me)
        now = int(time.time())
        try:
            with db:
                db.execute(
                    "INSERT INTO reactions (message_id, user_id, emoji, created_at) VALUES (?,?,?,?)",
                    (message_id, me, body.emoji, now),
                )
        except Exception:
            pass  # already exists (PK constraint)
    finally:
        db.close()

    await manager.broadcast(room_id, {
        "type": "reaction:update",
        "message_id": message_id,
        "emoji": body.emoji,
        "user_id": me,
        "action": "add",
    })
    return {"ok": True}


@router.delete("/rooms/{room_id}/leave", status_code=status.HTTP_200_OK)
def leave_room(room_id: int, current_user=Depends(get_current_user)):
    me = current_user["id"]
    db = get_db()
    try:
        row = db.execute("SELECT type FROM rooms WHERE id=?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Room not found")
        if row["type"] != "group":
            raise HTTPException(status_code=400, detail="Can only leave group rooms")
        _assert_member(db, room_id, me)
        with db:
            db.execute("DELETE FROM room_members WHERE room_id=? AND user_id=?", (room_id, me))
    finally:
        db.close()
    return {"ok": True}


@router.delete("/messages/{message_id}/reactions", status_code=status.HTTP_200_OK)
async def remove_reaction(
    message_id: int,
    emoji: str = Query(...),
    current_user=Depends(get_current_user),
):
    me = current_user["id"]
    db = get_db()
    try:
        msg_row = db.execute("SELECT room_id FROM messages WHERE id=?", (message_id,)).fetchone()
        if not msg_row:
            raise HTTPException(status_code=404)
        room_id = msg_row["room_id"]
        _assert_member(db, room_id, me)
        with db:
            db.execute(
                "DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?",
                (message_id, me, emoji),
            )
    finally:
        db.close()

    await manager.broadcast(room_id, {
        "type": "reaction:update",
        "message_id": message_id,
        "emoji": emoji,
        "user_id": me,
        "action": "remove",
    })
    return {"ok": True}
