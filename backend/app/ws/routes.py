import json

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from jose import JWTError

from app.auth.jwt_utils import decode_token
from app.db import get_db
from app.ws.manager import manager, video_manager

router = APIRouter()


@router.websocket("/ws/rooms/{room_id}")
async def websocket_room(room_id: int, ws: WebSocket, token: str = Query(...)):
    try:
        payload = decode_token(token)
    except JWTError:
        await ws.close(code=4001)
        return

    if payload.get("type") != "access":
        await ws.close(code=4001)
        return

    user_id = payload.get("sub")
    if not user_id:
        await ws.close(code=4001)
        return

    user_id = int(user_id)

    db = get_db()
    try:
        member = db.execute(
            """
            SELECT u.username FROM room_members rm
            JOIN users u ON u.id = rm.user_id
            WHERE rm.room_id=? AND rm.user_id=?
            """,
            (room_id, user_id),
        ).fetchone()
    finally:
        db.close()

    if not member:
        await ws.close(code=4003)
        return

    username = member["username"]

    await manager.connect(room_id, ws)
    try:
        while True:
            try:
                raw = await ws.receive_text()
            except WebSocketDisconnect:
                break

            try:
                data = json.loads(raw)
            except (json.JSONDecodeError, ValueError):
                continue  # ping or non-JSON keepalive

            event_type = data.get("type")

            if event_type == "typing:start":
                await manager.broadcast(room_id, {
                    "type": "typing:update",
                    "room_id": room_id,
                    "user_id": user_id,
                    "username": username,
                    "typing": True,
                })
            elif event_type == "typing:stop":
                await manager.broadcast(room_id, {
                    "type": "typing:update",
                    "room_id": room_id,
                    "user_id": user_id,
                    "username": username,
                    "typing": False,
                })
            elif event_type == "read:mark":
                msg_id = data.get("message_id")
                if isinstance(msg_id, int) and msg_id > 0:
                    db = get_db()
                    try:
                        with db:
                            db.execute(
                                "UPDATE room_members SET last_read_msg_id=? WHERE room_id=? AND user_id=?",
                                (msg_id, room_id, user_id),
                            )
                    finally:
                        db.close()
                    await manager.broadcast(room_id, {
                        "type": "read:update",
                        "room_id": room_id,
                        "user_id": user_id,
                        "last_read_msg_id": msg_id,
                    })
    finally:
        # clear typing on disconnect
        await manager.broadcast(room_id, {
            "type": "typing:update",
            "room_id": room_id,
            "user_id": user_id,
            "username": username,
            "typing": False,
        })
        manager.disconnect(room_id, ws)


@router.websocket("/ws/video")
async def websocket_video(ws: WebSocket, token: str = Query(...)):
    try:
        payload = decode_token(token)
    except JWTError:
        await ws.close(code=4001)
        return

    if payload.get("type") != "access":
        await ws.close(code=4001)
        return

    user_id = payload.get("sub")
    if not user_id:
        await ws.close(code=4001)
        return

    user_id = int(user_id)

    db = get_db()
    try:
        user = db.execute("SELECT username FROM users WHERE id=?", (user_id,)).fetchone()
    finally:
        db.close()

    if not user:
        await ws.close(code=4001)
        return

    await video_manager.connect(ws, user_id, user["username"])
    await video_manager.broadcast()  # immediately update all with new viewer count
    try:
        while True:
            try:
                raw = await ws.receive_text()
            except WebSocketDisconnect:
                break
            try:
                data = json.loads(raw)
            except (json.JSONDecodeError, ValueError):
                continue
            if data.get("type") == "position":
                pos = float(data.get("time", 0))
                video_manager.set_position(user_id, pos)
                await video_manager.broadcast()
    finally:
        video_manager.disconnect(user_id)
        await video_manager.broadcast()
