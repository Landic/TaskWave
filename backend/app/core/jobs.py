"""Background jobs (ARQ, `app.worker`), enqueued only after the transaction commits.

Like domain events: a rolled back request never sends an email about something that did not
happen. `enqueue_committed` runs when the request is done.
"""

import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Any

from arq import ArqRedis, create_pool
from arq.connections import RedisSettings
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_PENDING = "pending_jobs"
_COMMITTED = "committed_jobs"


@dataclass(frozen=True, slots=True)
class Job:
    function: str
    args: tuple[Any, ...]


Enqueuer = Callable[[Sequence[Job]], Awaitable[None]]

_pool: ArqRedis | None = None


async def get_arq_pool() -> ArqRedis:
    global _pool
    if _pool is None:
        _pool = await create_pool(RedisSettings.from_dsn(get_settings().redis_url))
    return _pool


async def close_arq_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.aclose()
        _pool = None


async def _to_arq(jobs: Sequence[Job]) -> None:
    pool = await get_arq_pool()
    for job in jobs:
        await pool.enqueue_job(job.function, *job.args)


_enqueuer: Enqueuer = _to_arq


def set_enqueuer(enqueuer: Enqueuer | None) -> None:
    """Replaces the queue (tests); None restores ARQ."""
    global _enqueuer
    _enqueuer = enqueuer or _to_arq


def enqueue_after_commit(db: AsyncSession, function: str, *args: Any) -> None:
    db.sync_session.info.setdefault(_PENDING, []).append(Job(function, args))


@event.listens_for(Session, "after_commit")
def _on_commit(session: Session) -> None:
    pending = session.info.pop(_PENDING, [])
    if pending:
        session.info.setdefault(_COMMITTED, []).extend(pending)


@event.listens_for(Session, "after_rollback")
def _on_rollback(session: Session) -> None:
    session.info.pop(_PENDING, None)


async def enqueue_committed(db: AsyncSession) -> None:
    info = db.sync_session.info
    info.pop(_PENDING, None)
    committed: list[Job] = info.pop(_COMMITTED, [])
    if not committed:
        return
    try:
        await _enqueuer(committed)
    except Exception:  # pragma: no cover - a queue outage must not fail a finished request
        logger.exception("Failed to enqueue %d jobs", len(committed))
