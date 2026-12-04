"""Who has a board open: Redis hash `presence:board:{id}` → {socket id: user and last ping}.

One field per socket (a user may have several tabs on several instances). A field older than the
TTL is stale: its socket closed without saying so (a crashed instance) and is dropped on read.
The key itself expires when nobody pings, so abandoned boards leave nothing behind.
"""

import json
import time
import uuid
from collections.abc import Awaitable, Sequence
from typing import cast

from redis.asyncio import Redis

from app.core.config import get_settings
from app.models import User
from app.schemas.board import BoardOut, PresenceUser


def presence_key(board_id: uuid.UUID) -> str:
    return f"presence:board:{board_id}"


def _ttl() -> int:
    return get_settings().presence_ttl_seconds


async def touch(redis: Redis, board_id: uuid.UUID, socket_id: str, user: User) -> None:
    value = json.dumps(
        {"id": str(user.id), "name": user.name, "avatar_url": user.avatar_url, "ts": time.time()}
    )
    key = presence_key(board_id)
    async with redis.pipeline(transaction=True) as pipe:
        pipe.hset(key, socket_id, value)
        pipe.expire(key, _ttl())
        await pipe.execute()


async def leave(redis: Redis, board_id: uuid.UUID, socket_id: str) -> None:
    await cast(Awaitable[int], redis.hdel(presence_key(board_id), socket_id))


def _fresh_users(raw: dict[str, str], now: float) -> tuple[dict[str, PresenceUser], list[str]]:
    users: dict[str, PresenceUser] = {}
    stale: list[str] = []
    for socket_id, value in raw.items():
        try:
            entry = json.loads(value)
            fresh = now - float(entry["ts"]) <= _ttl()
            user = PresenceUser(id=entry["id"], name=entry["name"], avatar_url=entry["avatar_url"])
        except (ValueError, KeyError, TypeError):
            fresh = False
        if not fresh:
            stale.append(socket_id)
            continue
        users.setdefault(str(user.id), user)
    return users, stale


async def online(redis: Redis, board_id: uuid.UUID) -> list[PresenceUser]:
    """People with the board open, by name; stale entries are removed."""
    key = presence_key(board_id)
    # decode_responses=True: keys and values are str
    raw = await cast(Awaitable[dict[str, str]], redis.hgetall(key))
    users, stale = _fresh_users(raw, time.time())
    if stale:
        await cast(Awaitable[int], redis.hdel(key, *stale))
    return sorted(users.values(), key=lambda user: (user.name.lower(), str(user.id)))


async def online_counts(redis: Redis, board_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not board_ids:
        return {}
    async with redis.pipeline(transaction=False) as pipe:
        for board_id in board_ids:
            pipe.hgetall(presence_key(board_id))
        results: list[dict[str, str]] = await pipe.execute()
    now = time.time()
    return {
        board_id: len(_fresh_users(raw, now)[0])
        for board_id, raw in zip(board_ids, results, strict=True)
    }


async def with_online_counts[T: BoardOut](redis: Redis, boards: list[T]) -> list[T]:
    """Fills `online_count` of board tiles (one Redis round trip)."""
    counts = await online_counts(redis, [board.id for board in boards])
    for board in boards:
        board.online_count = counts.get(board.id, 0)
    return boards
