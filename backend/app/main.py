from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.health import router as health_router
from app.api.openapi import DESCRIPTION, install_openapi
from app.api.v1 import api_router
from app.api.ws import router as ws_router
from app.core.config import Settings, get_settings
from app.core.db import engine
from app.core.errors import register_error_handlers
from app.core.events import set_publisher
from app.core.jobs import close_arq_pool
from app.core.logging import REQUEST_ID_HEADER, RequestIdMiddleware, setup_logging
from app.core.redis import close_redis, get_redis
from app.core.upload_limit import UploadLimitMiddleware
from app.realtime.broker import RedisPublisher
from app.realtime.hub import close_hub


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Committed events go to Redis, every instance delivers them to its sockets
    set_publisher(RedisPublisher(get_redis))
    yield
    set_publisher(None)
    await close_hub()
    await close_arq_pool()
    await close_redis()
    await engine.dispose()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    setup_logging(settings.log_level, json_format=settings.is_prod)

    app = FastAPI(
        title="TaskWave API",
        version="1.0.0",
        description=DESCRIPTION,
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )

    # Innermost of the middlewares, so its 413 answers still get CORS headers
    app.add_middleware(
        UploadLimitMiddleware,
        limits=[
            (r"/api/v1/cards/[^/]+/attachments", lambda: get_settings().max_attachment_bytes),
            (r"/api/v1/users/me/avatar", lambda: get_settings().max_avatar_bytes),
        ],
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Client-Mutation-Id", REQUEST_ID_HEADER],
        expose_headers=[REQUEST_ID_HEADER, "Retry-After"],
    )
    app.add_middleware(RequestIdMiddleware)

    register_error_handlers(app)
    app.include_router(health_router)
    app.include_router(api_router)
    app.include_router(ws_router)
    install_openapi(app)
    return app


app = create_app()
