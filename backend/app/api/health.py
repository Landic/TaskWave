import logging
from typing import Literal

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.redis import get_redis

logger = logging.getLogger(__name__)

router = APIRouter(tags=["system"])

CheckStatus = Literal["ok", "error"]


class HealthResponse(BaseModel):
    status: CheckStatus
    database: CheckStatus
    redis: CheckStatus


async def _check_db(db: AsyncSession) -> CheckStatus:
    try:
        await db.execute(text("SELECT 1"))
    except Exception:
        logger.exception("Health check: database unavailable")
        return "error"
    return "ok"


async def _check_redis(redis: Redis) -> CheckStatus:
    try:
        await redis.ping()
    except Exception:
        logger.exception("Health check: redis unavailable")
        return "error"
    return "ok"


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Проверка работоспособности",
    responses={503: {"model": HealthResponse, "description": "Зависимость недоступна"}},
)
async def health(
    response: Response,
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> HealthResponse:
    database = await _check_db(db)
    redis_status = await _check_redis(redis)
    overall: CheckStatus = "ok" if database == redis_status == "ok" else "error"
    if overall != "ok":
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return HealthResponse(status=overall, database=database, redis=redis_status)
