"""Redis-based rate limiting (fixed window)."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from fastapi import Depends, Request, status
from redis.asyncio import Redis

from app.core.errors import AppError
from app.core.redis import get_redis


class TooManyRequestsError(AppError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    code = "too_many_requests"
    message = "Too many requests. Please try again later"

    def __init__(self, retry_after: int, message: str | None = None, code: str | None = None):
        retry_after = max(retry_after, 1)
        super().__init__(
            message,
            code=code,
            details={"retry_after": retry_after},
            headers={"Retry-After": str(retry_after)},
        )


@dataclass(frozen=True)
class WindowState:
    count: int
    ttl: int


class RateLimiter:
    def __init__(self, redis: Redis, prefix: str = "rl") -> None:
        self.redis = redis
        self.prefix = prefix

    def _key(self, name: str) -> str:
        return f"{self.prefix}:{name}"

    async def hit(self, name: str, window_seconds: int) -> WindowState:
        """Increments the window counter and returns its state."""
        key = self._key(name)
        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.incr(key)
            pipe.expire(key, window_seconds, nx=True)
            pipe.ttl(key)
            count, _, ttl = await pipe.execute()
        return WindowState(count=int(count), ttl=int(ttl))

    async def peek(self, name: str) -> WindowState:
        key = self._key(name)
        async with self.redis.pipeline(transaction=False) as pipe:
            pipe.get(key)
            pipe.ttl(key)
            count, ttl = await pipe.execute()
        return WindowState(count=int(count or 0), ttl=max(int(ttl), 0))

    async def reset(self, name: str) -> None:
        await self.redis.delete(self._key(name))


def get_rate_limiter(redis: Redis = Depends(get_redis)) -> RateLimiter:
    return RateLimiter(redis)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def limit_by_ip(
    name: str, limit: int, window_seconds: int
) -> Callable[[Request, RateLimiter], Awaitable[None]]:
    """FastAPI dependency: at most `limit` requests per IP within the window."""

    async def dependency(
        request: Request, limiter: RateLimiter = Depends(get_rate_limiter)
    ) -> None:
        state = await limiter.hit(f"{name}:{client_ip(request)}", window_seconds)
        if state.count > limit:
            raise TooManyRequestsError(state.ttl)

    return dependency
