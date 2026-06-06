# Messenger

A real-time chat app. Supports DMs, group rooms, file sharing, emoji reactions, typing indicators, read receipts, an Ollama AI user, and a live weather widget.

**Stack:** FastAPI, SQLite, React, Vite, TypeScript, WebSocket, Ollama

---

## Test accounts

The database is pre-seeded with two accounts:

| Username     | Password |
| ------------ | -------- |
| oswaldodylan | 123456   |
| alice        | 123456   |

---

## Prerequisites

**Python 3.10+**

```bash
sudo apt update && sudo apt install python3 python3-pip -y
```

**Node.js 18+**

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install nodejs -y
```

Verify:

```bash
python3 --version
node --version
npm --version
```

**Ollama (optional, for AI replies)**

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull llama3.2:3b
```

---

## Running locally

**Backend**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 -m uvicorn app.main:app --reload
```

Runs on `http://localhost:8000`.

**Frontend**

```bash
cd frontend
npm install
npm run dev
```

Runs on `http://localhost:5173`. Vite proxies `/api` and `/ws` to the backend.

**Ollama (optional)**

```bash
ollama pull llama3.2:3b
```

User `ollama` (id=1) is seeded automatically. Add it to a room and it replies to messages.

---

## Running on a local network

This covers a setup where the backend runs on one machine (e.g. `10.10.10.2`) and two other machines (`10.10.10.3`, `10.10.10.4`) use it as clients.

### Option A: Vite on the server (recommended)

Run everything on `10.10.10.2`. No config changes needed.

```bash
# on 10.10.10.2 — terminal 1
cd backend
python3 -m uvicorn app.main:app --reload

# on 10.10.10.2 — terminal 2
cd frontend
npm run dev -- --host
```

On `10.10.10.3` and `10.10.10.4`, open a browser and go to `http://10.10.10.2:5173`. Done.

Vite's proxy runs on the server, so all `/api` and `/ws` requests from any browser get forwarded to `localhost:8000` on `10.10.10.2`.

### Option B: Vite on each client machine

Use this if you want the frontend dev server running on the client machines directly. You need Node.js installed on each client.

No file editing needed. Pass the backend address as an inline env var:

```bash
# on 10.10.10.3
cd frontend
npm install
BACKEND_URL=http://10.10.10.2:8000 npm run dev -- --host

# on 10.10.10.4 (same command)
cd frontend
npm install
BACKEND_URL=http://10.10.10.2:8000 npm run dev -- --host
```

Open `http://localhost:5173` on each client machine.

`BACKEND_URL` tells Vite where to proxy `/api` and `/ws`. Without it, Vite falls back to `localhost:8000` (for single-machine dev).

The backend still runs only on `10.10.10.2` and does not need any changes.

---

## Ollama and weather

**Ollama** runs on the same machine as the backend. The URL defaults to `http://localhost:11434` and does not need to change. If you want to run Ollama on a different machine, set the env var:

```bash
OLLAMA_URL=http://<ollama-machine-ip>:11434 python3 -m uvicorn app.main:app --reload
```

**Weather** uses Open-Meteo and Nominatim, both public APIs with no key required. No config needed. The backend proxies the request so the browser never calls those APIs directly.

---

## Folder structure

```
hw5/
├── backend/
│   ├── app/
│   │   ├── main.py              # app entry, CORS, router mounting
│   │   ├── config.py            # env vars, paths, constants
│   │   ├── db.py                # SQLite connection, init, migrations
│   │   ├── schema.sql           # table definitions, FTS5, triggers
│   │   ├── auth/
│   │   │   ├── routes.py        # signup, login, refresh, logout
│   │   │   ├── deps.py          # get_current_user dependency
│   │   │   └── jwt_utils.py     # token create/decode
│   │   ├── routes/
│   │   │   ├── users.py         # user list, /me, avatar upload
│   │   │   ├── messages.py      # rooms, messages, reactions, search
│   │   │   ├── files.py         # file upload and serve
│   │   │   ├── weather.py       # Open-Meteo proxy
│   │   │   └── video.py         # video streaming with Range support
│   │   └── ws/
│   │       ├── manager.py       # WebSocket connection manager
│   │       └── routes.py        # WS endpoints for chat and video
│   ├── data/app.db              # SQLite database (auto-created)
│   ├── uploads/                 # uploaded files
│   ├── media/                   # video files (add sample.mp4 here)
│   └── requirements.txt
└── frontend/
    ├── index.html
    └── src/
        ├── App.tsx              # routes, PrivateRoute guard
        ├── types.ts             # shared TypeScript interfaces
        ├── index.css            # design tokens (OKLCH colors, fonts)
        ├── api/
        │   └── client.ts        # axios instance, token injection, 401 refresh
        ├── store/
        │   └── authStore.ts     # Zustand auth state
        ├── hooks/
        │   └── useRoomSocket.ts # WebSocket hook per room
        ├── pages/
        │   ├── LoginPage.tsx    # login and signup
        │   ├── MessengerPage.tsx# main chat layout and state
        │   └── VideoRoom.tsx    # video player page
        └── components/
            ├── Sidebar.tsx      # room list, user list, me bar
            ├── ChatWindow.tsx   # message bubbles, input, search
            ├── Avatar.tsx       # initials or photo avatar
            ├── GroupRoomModal.tsx   # create group room
            ├── GroupMembersModal.tsx # view group members
            └── WeatherWidget.tsx    # live weather display
```

---

## API routes

### Auth

| Method | Path                | Description                                       |
| ------ | ------------------- | ------------------------------------------------- |
| POST   | `/api/auth/signup`  | Create a new account                              |
| POST   | `/api/auth/login`   | Login, returns access token + sets refresh cookie |
| POST   | `/api/auth/refresh` | Rotate refresh token, return new access token     |
| POST   | `/api/auth/logout`  | Revoke refresh token                              |

### Users

| Method | Path                   | Description                                  |
| ------ | ---------------------- | -------------------------------------------- |
| GET    | `/api/users`           | List all users with online status and avatar |
| GET    | `/api/me`              | Return the current user's profile            |
| POST   | `/api/users/me/avatar` | Upload a profile photo                       |

### Rooms and messages

| Method | Path                           | Description                           |
| ------ | ------------------------------ | ------------------------------------- |
| POST   | `/api/rooms/dm`                | Get or create a DM room with a user   |
| POST   | `/api/rooms/group`             | Create a group room                   |
| GET    | `/api/rooms`                   | List all rooms for the current user   |
| GET    | `/api/rooms/{id}/members`      | List room members with read positions |
| GET    | `/api/rooms/{id}/messages`     | Fetch message history (paginated)     |
| GET    | `/api/rooms/{id}/search`       | Full-text search messages in a room   |
| POST   | `/api/rooms/{id}/messages`     | Send a message                        |
| DELETE | `/api/rooms/{id}/leave`        | Leave a group room                    |
| POST   | `/api/messages/{id}/reactions` | Add an emoji reaction                 |
| DELETE | `/api/messages/{id}/reactions` | Remove an emoji reaction              |

### Files

| Method | Path              | Description               |
| ------ | ----------------- | ------------------------- |
| POST   | `/api/files`      | Upload a file (max 50 MB) |
| GET    | `/api/files/{id}` | Serve a file              |

### Other

| Method | Path                    | Description                                |
| ------ | ----------------------- | ------------------------------------------ |
| GET    | `/api/weather`          | Proxy to Open-Meteo for weather data       |
| GET    | `/api/video/{filename}` | Stream a video file with Range/206 support |

### WebSocket

| Path                            | Description                                                  |
| ------------------------------- | ------------------------------------------------------------ |
| `WS /ws/rooms/{room_id}?token=` | Real-time events: messages, typing, read receipts, reactions |
| `WS /ws/video`                  | Video room sync                                              |

---

## Notes

- Access token expires in 15 minutes. Refresh token lasts 7 days (HttpOnly cookie).
- `ollama` user (id=1) is always seeded. Its password hash is `!` and will never match bcrypt, so it cannot be logged into.
- Place `sample.mp4` in `backend/media/` to use the video room.
- `secure=False` on the refresh cookie. Set to `True` behind HTTPS in production.
