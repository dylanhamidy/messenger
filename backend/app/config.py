import os
from pathlib import Path

SECRET_KEY: str = os.getenv("SECRET_KEY", "dev-secret-change-in-production")
ALGORITHM: str = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
REFRESH_TOKEN_EXPIRE_DAYS: int = 7

OLLAMA_URL: str = os.getenv("OLLAMA_URL", "http://localhost:11434")
CORS_ORIGIN: str = os.getenv("CORS_ORIGIN", "http://localhost:5173")

DB_PATH: Path = Path(os.getenv("DB_PATH", str(Path(__file__).parent.parent / "data" / "app.db")))

UPLOAD_DIR: Path = Path(os.getenv("UPLOAD_DIR", str(Path(__file__).parent.parent / "uploads")))
MAX_UPLOAD_BYTES: int = 50 * 1024 * 1024  # 50 MB
