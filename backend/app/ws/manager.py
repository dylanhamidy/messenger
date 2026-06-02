from collections import defaultdict

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self):
        # room_id -> set of active WebSocket connections
        self._rooms: dict[int, set[WebSocket]] = defaultdict(set)

    async def connect(self, room_id: int, ws: WebSocket) -> None:
        await ws.accept()
        self._rooms[room_id].add(ws)

    def disconnect(self, room_id: int, ws: WebSocket) -> None:
        self._rooms[room_id].discard(ws)

    async def broadcast(self, room_id: int, data: dict) -> None:
        dead: set[WebSocket] = set()
        for ws in self._rooms[room_id]:
            try:
                await ws.send_json(data)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self._rooms[room_id].discard(ws)


manager = ConnectionManager()


class VideoManager:
    """Tracks live video viewer positions. Mirrors HW4 multicast: server fans out
    everyone's position to all connected clients so the timeline shows shared dots."""

    def __init__(self):
        # user_id -> {ws, username, position}
        self._viewers: dict[int, dict] = {}

    async def connect(self, ws: WebSocket, user_id: int, username: str) -> None:
        await ws.accept()
        self._viewers[user_id] = {"ws": ws, "username": username, "position": 0.0}

    def disconnect(self, user_id: int) -> None:
        self._viewers.pop(user_id, None)

    def set_position(self, user_id: int, position: float) -> None:
        if user_id in self._viewers:
            self._viewers[user_id]["position"] = position

    def viewer_list(self) -> list:
        return [
            {"user_id": uid, "username": v["username"], "position": v["position"]}
            for uid, v in self._viewers.items()
        ]

    async def broadcast(self) -> None:
        payload = {"type": "positions", "viewers": self.viewer_list()}
        dead = []
        for uid, v in list(self._viewers.items()):
            try:
                await v["ws"].send_json(payload)
            except Exception:
                dead.append(uid)
        for uid in dead:
            self._viewers.pop(uid, None)


video_manager = VideoManager()
