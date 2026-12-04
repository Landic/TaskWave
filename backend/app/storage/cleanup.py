"""Deleting files only after the transaction that removed their rows has committed.

A rollback keeps the files; deletion failures only leave orphans and are logged.
"""

import logging
from collections.abc import Iterable

from sqlalchemy import ColumnElement, event, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.models import Attachment, Card
from app.storage import get_storage

logger = logging.getLogger(__name__)

_PENDING = "pending_file_deletions"
_COMMITTED = "committed_file_deletions"


def delete_after_commit(db: AsyncSession, keys: Iterable[str]) -> None:
    db.sync_session.info.setdefault(_PENDING, []).extend(keys)


async def delete_card_files(db: AsyncSession, cards: ColumnElement[bool]) -> None:
    """Schedules the attachment files of the matching cards (before the rows are deleted)."""
    keys = await db.scalars(
        select(Attachment.file_path).join(Card, Card.id == Attachment.card_id).where(cards)
    )
    delete_after_commit(db, keys)


@event.listens_for(Session, "after_commit")
def _on_commit(session: Session) -> None:
    pending = session.info.pop(_PENDING, [])
    if pending:
        session.info.setdefault(_COMMITTED, []).extend(pending)


@event.listens_for(Session, "after_rollback")
def _on_rollback(session: Session) -> None:
    session.info.pop(_PENDING, None)


async def delete_committed_files(db: AsyncSession) -> None:
    info = db.sync_session.info
    info.pop(_PENDING, None)
    keys: list[str] = info.pop(_COMMITTED, [])
    storage = get_storage()
    for key in keys:
        try:
            await storage.delete(key)
        except Exception:  # pragma: no cover - a leftover file must not fail the request
            logger.exception("Failed to delete file %s", key)
