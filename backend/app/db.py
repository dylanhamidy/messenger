import sqlite3
import os
import time
from pathlib import Path

DB_PATH = Path(__file__).parent.parent / "data" / "app.db"
SCHEMA_PATH = Path(__file__).parent / "schema.sql"


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = get_db()
    with conn:
        conn.executescript(SCHEMA_PATH.read_text())
        _seed_ollama_user(conn)
        _migrate(conn)
    conn.close()
    print(f"DB initialized at {DB_PATH}")


def _migrate(conn: sqlite3.Connection) -> None:
    try:
        conn.execute("ALTER TABLE users ADD COLUMN avatar_file_id INTEGER REFERENCES files(id)")
    except Exception:
        pass


def _seed_ollama_user(conn: sqlite3.Connection) -> None:
    # Reserved user_id=1 for Ollama AI assistant — always online, password never matches
    existing = conn.execute("SELECT id FROM users WHERE id = 1").fetchone()
    if existing:
        return
    now = int(time.time())
    # Insert with explicit id=1; use impossible bcrypt hash so login always fails
    conn.execute(
        "INSERT INTO users (id, username, password_hash, created_at, last_seen) VALUES (?, ?, ?, ?, ?)",
        (1, "ollama", "!", now, now),
    )


if __name__ == "__main__":
    init_db()
