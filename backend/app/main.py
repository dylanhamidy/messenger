from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.auth.routes import router as auth_router
from app.config import CORS_ORIGIN
from app.db import init_db
from app.routes.files import router as files_router
from app.routes.messages import router as messages_router
from app.routes.users import router as users_router
from app.routes.video import router as video_router
from app.routes.weather import router as weather_router
from app.ws.routes import router as ws_router

limiter = Limiter(key_func=get_remote_address)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(lifespan=lifespan)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[CORS_ORIGIN],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(users_router)
app.include_router(messages_router)
app.include_router(files_router)
app.include_router(weather_router)
app.include_router(video_router)
app.include_router(ws_router)
