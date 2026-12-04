"""Publishing: committed domain events go to Redis channels `board:{id}` and `user:{id}`."""

import json
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from typing import Any

from redis.asyncio import Redis

from app.core.events import DomainEvent


def _dumps(message: dict[str, Any]) -> str:
    return json.dumps(message, default=str, separators=(",", ":"), ensure_ascii=False)


def envelope(event: DomainEvent) -> str:
    """The message clients receive: `{type, board_id, actor, data, ts, client_mutation_id}`."""
    actor = (
        {"id": str(event.actor_id), "name": event.actor_name}
        if event.actor_id is not None
        else None
    )
    return _dumps(
        {
            "type": event.type,
            "board_id": str(event.board_id) if event.board_id else None,
            "actor": actor,
            "data": event.data,
            "ts": event.ts.isoformat(),
            "client_mutation_id": event.client_mutation_id,
        }
    )


def server_message(type_: str, board_id: object | None, data: dict[str, Any]) -> str:
    """A message without a request behind it (presence)."""
    return _dumps(
        {
            "type": type_,
            "board_id": str(board_id) if board_id else None,
            "actor": None,
            "data": data,
            "ts": datetime.now(UTC).isoformat(),
            "client_mutation_id": None,
        }
    )


class RedisPublisher:
    """`app.core.events` publisher: one pipeline per request, after the commit."""

    def __init__(self, redis: Callable[[], Redis]) -> None:
        self._redis = redis

    async def __call__(self, events: Sequence[DomainEvent]) -> None:
        async with self._redis().pipeline(transaction=False) as pipe:
            for event in events:
                pipe.publish(event.channel, envelope(event))
            await pipe.execute()
