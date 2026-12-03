"""Board and card history (FR-CRD-10)."""

import base64
import binascii
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Select, and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import AppError
from app.models import ActivityLog, User
from app.schemas.activity import ActivityOut, ActivityPage
from app.schemas.workspace import UserPublic

DEFAULT_PAGE_SIZE = 30
MAX_PAGE_SIZE = 100


def record(
    db: AsyncSession,
    *,
    board_id: uuid.UUID,
    user: User | None,
    action: str,
    card_id: uuid.UUID | None = None,
    payload: dict[str, Any] | None = None,
) -> None:
    """Adds an entry to the session; it is saved with the service's commit."""
    db.add(
        ActivityLog(
            board_id=board_id,
            card_id=card_id,
            user_id=user.id if user else None,
            action=action,
            payload=payload or {},
            # The application clock keeps entries of one transaction in order
            created_at=datetime.now(UTC),
        )
    )


def invalid_cursor() -> AppError:
    return AppError("Invalid cursor", code="invalid_cursor")


def encode_cursor(created_at: datetime, item_id: uuid.UUID) -> str:
    raw = f"{created_at.isoformat()}|{item_id}".encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode()
        created_at, item_id = raw.split("|")
        parsed = datetime.fromisoformat(created_at)
        if parsed.tzinfo is None:
            raise ValueError("naive datetime")
        return parsed, uuid.UUID(item_id)
    except (binascii.Error, UnicodeDecodeError, ValueError) as exc:
        raise invalid_cursor() from exc


async def _page(
    db: AsyncSession, query: Select[ActivityLog], limit: int, cursor: str | None
) -> ActivityPage:
    if cursor:
        created_at, item_id = decode_cursor(cursor)
        query = query.where(
            or_(
                ActivityLog.created_at < created_at,
                and_(ActivityLog.created_at == created_at, ActivityLog.id < item_id),
            )
        )
    rows = list(
        await db.scalars(
            query.options(selectinload(ActivityLog.user))
            .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
            .limit(limit + 1)
        )
    )
    items = rows[:limit]
    next_cursor = (
        encode_cursor(items[-1].created_at, items[-1].id) if len(rows) > limit and items else None
    )
    return ActivityPage(
        items=[
            ActivityOut(
                id=item.id,
                board_id=item.board_id,
                card_id=item.card_id,
                action=item.action,
                payload=item.payload,
                user=UserPublic.model_validate(item.user) if item.user else None,
                created_at=item.created_at,
            )
            for item in items
        ],
        next_cursor=next_cursor,
    )


async def board_activity(
    db: AsyncSession, board_id: uuid.UUID, *, limit: int, cursor: str | None
) -> ActivityPage:
    return await _page(
        db, select(ActivityLog).where(ActivityLog.board_id == board_id), limit, cursor
    )


async def card_activity(
    db: AsyncSession, card_id: uuid.UUID, *, limit: int, cursor: str | None
) -> ActivityPage:
    return await _page(db, select(ActivityLog).where(ActivityLog.card_id == card_id), limit, cursor)
