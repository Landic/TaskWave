"""Delivery: one Redis subscription per process, fanned out to the local sockets.

A channel is subscribed while at least one local socket needs it, so an instance only receives
events of boards that are open on it. If the Redis connection breaks, the reader reconnects with
exponential backoff and subscribes to every needed channel again.
"""

import asyncio
import contextlib
import json
import logging
from typing import Protocol

from redis.asyncio import Redis
from redis.asyncio.client import PubSub
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)


PRESENCE_PREFIX = '{"type":"presence.update"'


class Subscriber(Protocol):
    def deliver(self, message: str) -> None:
        """Must not block: the reader serves every socket of the process."""


class Hub:
    def __init__(
        self, redis: Redis, *, retry_delay: float = 0.2, max_retry_delay: float = 10.0
    ) -> None:
        self._redis = redis
        self._retry_delay = retry_delay
        self._max_retry_delay = max_retry_delay
        self._subscribers: dict[str, set[Subscriber]] = {}
        self._pubsub: PubSub | None = None
        self._reader: asyncio.Task[None] | None = None
        self._lock = asyncio.Lock()
        # Last presence sent per board channel by this process (skips repeats)
        self.last_presence: dict[str, frozenset[str]] = {}

    @property
    def channels(self) -> set[str]:
        return set(self._subscribers)

    async def subscribe(self, channel: str, subscriber: Subscriber) -> None:
        async with self._lock:
            subscribers = self._subscribers.setdefault(channel, set())
            subscribers.add(subscriber)
            if len(subscribers) > 1:
                return
            if self._pubsub is None:
                self._pubsub = self._redis.pubsub()
            try:
                await self._pubsub.subscribe(channel)
            except RedisError:
                # The reader subscribes again once Redis is back
                logger.warning("Redis subscribe failed for %s", channel, exc_info=True)
            if self._reader is None or self._reader.done():
                self._reader = asyncio.create_task(self._read(), name="realtime-hub-reader")

    async def unsubscribe(self, channel: str, subscriber: Subscriber) -> None:
        async with self._lock:
            subscribers = self._subscribers.get(channel)
            if subscribers is None:
                return
            subscribers.discard(subscriber)
            if subscribers:
                return
            del self._subscribers[channel]
            self.last_presence.pop(channel, None)
            if not self._subscribers:
                await self._stop()
            elif self._pubsub is not None:
                with contextlib.suppress(RedisError):
                    await self._pubsub.unsubscribe(channel)

    def _remember_presence(self, channel: str, message: str) -> None:
        if channel not in self._subscribers:
            return
        try:
            users = json.loads(message)["data"]["users"]
            self.last_presence[channel] = frozenset(str(user["id"]) for user in users)
        except (ValueError, KeyError, TypeError):
            self.last_presence.pop(channel, None)

    async def close(self) -> None:
        async with self._lock:
            self._subscribers.clear()
            await self._stop()

    async def _stop(self) -> None:
        """Stops the reader and releases the pub/sub connection (no channel is needed)."""
        reader, self._reader = self._reader, None
        if reader is not None and reader is not asyncio.current_task():
            reader.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await reader
        pubsub, self._pubsub = self._pubsub, None
        if pubsub is not None:
            with contextlib.suppress(RedisError, OSError):
                # Explicitly: the pooled connection may outlive the pub/sub object
                await pubsub.unsubscribe()
                await pubsub.aclose()  # type: ignore[no-untyped-call]  # redis 5 stubs

    async def _reconnect(self) -> None:
        async with self._lock:
            old, self._pubsub = self._pubsub, self._redis.pubsub()
            if old is not None:
                with contextlib.suppress(RedisError, OSError):
                    await old.aclose()  # type: ignore[no-untyped-call]  # redis 5 stubs
            if self._subscribers:
                await self._pubsub.subscribe(*self._subscribers)

    def _dispatch(self, channel: str, message: str) -> None:
        # Presence sent by any instance is the latest known state (see `broadcast_presence`)
        if message.startswith(PRESENCE_PREFIX):
            self._remember_presence(channel, message)
        for subscriber in list(self._subscribers.get(channel, ())):
            try:
                subscriber.deliver(message)
            except Exception:  # pragma: no cover - one broken socket must not stop the others
                logger.exception("Delivery failed on %s", channel)

    async def _read(self) -> None:
        delay = self._retry_delay
        while True:
            try:
                pubsub = self._pubsub
                if pubsub is None:
                    return
                message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                delay = self._retry_delay
                if message is not None and message["type"] == "message":
                    self._dispatch(message["channel"], message["data"])
            except (RedisError, OSError, RuntimeError):
                logger.warning("Redis pub/sub connection lost; reconnecting in %.1fs", delay)
                await asyncio.sleep(delay)
                delay = min(delay * 2, self._max_retry_delay)
                try:
                    await self._reconnect()
                except (RedisError, OSError):
                    logger.warning("Redis reconnect failed", exc_info=True)


_hub: Hub | None = None


def get_hub() -> Hub:
    """The process-wide hub (FastAPI dependency; tests override it)."""
    global _hub
    if _hub is None:
        from app.core.redis import get_redis

        _hub = Hub(get_redis())
    return _hub


async def close_hub() -> None:
    global _hub
    if _hub is not None:
        await _hub.close()
        _hub = None
