from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from redis.asyncio import Redis

from app.core.errors import register_error_handlers
from app.core.rate_limit import RateLimiter, limit_by_ip
from app.core.redis import get_redis


async def test_rate_limiter_counts_and_resets(redis: Redis) -> None:
    limiter = RateLimiter(redis)

    assert (await limiter.peek("k")).count == 0
    first = await limiter.hit("k", 60)
    second = await limiter.hit("k", 60)

    assert (first.count, second.count) == (1, 2)
    assert 0 < second.ttl <= 60
    assert (await limiter.peek("k")).count == 2

    await limiter.reset("k")
    assert (await limiter.peek("k")).count == 0


async def test_limit_by_ip_dependency(redis: Redis) -> None:
    app = FastAPI()
    register_error_handlers(app)
    app.dependency_overrides[get_redis] = lambda: redis

    @app.get("/limited", dependencies=[Depends(limit_by_ip("test", limit=2, window_seconds=60))])
    async def limited() -> dict[str, bool]:
        return {"ok": True}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        statuses = [(await client.get("/limited")).status_code for _ in range(3)]
        blocked = await client.get("/limited")

    assert statuses == [200, 200, 429]
    assert blocked.json()["error"]["code"] == "too_many_requests"
    assert int(blocked.headers["retry-after"]) > 0
