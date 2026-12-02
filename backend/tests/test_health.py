from fastapi import FastAPI
from httpx import AsyncClient

from app.core.redis import get_redis


async def test_health_ok(client: AsyncClient) -> None:
    response = await client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok", "redis": "ok"}
    assert response.headers["x-request-id"]


async def test_health_reports_redis_failure(app: FastAPI, client: AsyncClient) -> None:
    class BrokenRedis:
        async def ping(self) -> bool:
            raise ConnectionError("redis is down")

    app.dependency_overrides[get_redis] = BrokenRedis

    response = await client.get("/health")

    assert response.status_code == 503
    assert response.json() == {"status": "error", "database": "ok", "redis": "error"}


async def test_request_id_is_propagated(client: AsyncClient) -> None:
    response = await client.get("/health", headers={"X-Request-ID": "abc123"})

    assert response.headers["x-request-id"] == "abc123"


async def test_openapi_is_available(client: AsyncClient) -> None:
    response = await client.get("/api/openapi.json")

    assert response.status_code == 200
    assert response.json()["info"]["title"] == "TaskWave API"
