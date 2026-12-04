"""Domain events (ARCHITECTURE.md §4).

Services add events to the session; they become "committed" only when the transaction commits
and are dropped on rollback. `publish_committed` runs after the request and hands committed
events to the publisher (Redis in the running app, see `app.realtime.broker`).
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

# X-Client-Mutation-Id of the current request: lets a client ignore echoes of its own changes
client_mutation_id_var: ContextVar[str | None] = ContextVar("client_mutation_id", default=None)
# (id, name) of the signed-in user of the current request: events name their actor without a query
current_actor_var: ContextVar[tuple[uuid.UUID, str] | None] = ContextVar(
    "current_actor", default=None
)

_PENDING = "pending_events"
_COMMITTED = "committed_events"


@dataclass(frozen=True, slots=True)
class DomainEvent:
    """An event for the `board:{board_id}` channel, or for `user:{user_id}` (notifications)."""

    type: str
    board_id: uuid.UUID | None
    actor_id: uuid.UUID | None
    data: dict[str, Any]
    client_mutation_id: str | None = field(default_factory=client_mutation_id_var.get)
    ts: datetime = field(default_factory=lambda: datetime.now(UTC))
    user_id: uuid.UUID | None = None
    request_actor: tuple[uuid.UUID, str] | None = field(default_factory=current_actor_var.get)

    @property
    def channel(self) -> str:
        return f"user:{self.user_id}" if self.user_id else f"board:{self.board_id}"

    @property
    def actor_name(self) -> str | None:
        if self.request_actor and self.request_actor[0] == self.actor_id:
            return self.request_actor[1]
        return None


Publisher = Callable[[Sequence[DomainEvent]], Awaitable[None]]


async def _log_only(events: Sequence[DomainEvent]) -> None:
    for item in events:
        logger.debug("event %s %s", item.type, item.channel)


_publisher: Publisher = _log_only


def set_publisher(publisher: Publisher | None) -> None:
    """Replaces the publisher (realtime layer, tests); None restores the default."""
    global _publisher
    _publisher = publisher or _log_only


def add_event(
    db: AsyncSession,
    type_: str,
    board_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    data: dict[str, Any],
) -> None:
    db.sync_session.info.setdefault(_PENDING, []).append(
        DomainEvent(type_, board_id, actor_id, data)
    )


def add_user_event(
    db: AsyncSession,
    type_: str,
    user_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    data: dict[str, Any],
) -> None:
    """An event only for one user (their notifications), on the `user:{id}` channel."""
    db.sync_session.info.setdefault(_PENDING, []).append(
        DomainEvent(type_, None, actor_id, data, user_id=user_id)
    )


@event.listens_for(Session, "after_commit")
def _on_commit(session: Session) -> None:
    pending = session.info.pop(_PENDING, [])
    if pending:
        session.info.setdefault(_COMMITTED, []).extend(pending)


@event.listens_for(Session, "after_rollback")
def _on_rollback(session: Session) -> None:
    session.info.pop(_PENDING, None)


async def publish_committed(db: AsyncSession) -> None:
    """Publishes events of committed transactions; uncommitted ones are dropped."""
    info = db.sync_session.info
    info.pop(_PENDING, None)
    committed: list[DomainEvent] = info.pop(_COMMITTED, [])
    if not committed:
        return
    try:
        await _publisher(committed)
    except Exception:  # pragma: no cover - realtime must never break a finished request
        logger.exception("Failed to publish %d events", len(committed))
