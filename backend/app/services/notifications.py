"""In-app notifications (FR-NTF-01..03): stored per user and pushed on the `user:{id}` channel."""

import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import NotFoundError
from app.core.events import add_user_event
from app.models import Notification, User
from app.schemas.notification import NotificationOut, NotificationPage, UnreadCount
from app.schemas.workspace import UserPublic
from app.services.activity import decode_cursor, encode_cursor

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


def notification_out(item: Notification, actor: User | None) -> NotificationOut:
    return NotificationOut(
        id=item.id,
        type=item.type,
        actor=UserPublic.model_validate(actor) if actor else None,
        payload=item.payload,
        is_read=item.is_read,
        created_at=item.created_at,
    )


def notify(
    db: AsyncSession,
    *,
    user_ids: Iterable[uuid.UUID],
    type_: str,
    actor: User | None,
    payload: dict[str, Any],
) -> None:
    """Adds a notification for each user except the actor; saved with the service's commit."""
    for user_id in dict.fromkeys(user_ids):
        if actor is not None and user_id == actor.id:
            continue
        item = Notification(
            id=uuid.uuid4(),
            user_id=user_id,
            actor_id=actor.id if actor else None,
            type=type_,
            payload=payload,
            is_read=False,
            # The application clock keeps notifications of one transaction in order
            created_at=datetime.now(UTC),
        )
        db.add(item)
        add_user_event(
            db,
            "notification.created",
            user_id,
            actor.id if actor else None,
            {"notification": notification_out(item, actor).model_dump(mode="json")},
        )


async def unread_count(db: AsyncSession, user_id: uuid.UUID) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user_id, Notification.is_read.is_(False))
    )
    return int(count or 0)


async def page(
    db: AsyncSession, user: User, *, limit: int, cursor: str | None, unread_only: bool
) -> NotificationPage:
    query = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        query = query.where(Notification.is_read.is_(False))
    if cursor:
        created_at, item_id = decode_cursor(cursor)
        query = query.where(
            or_(
                Notification.created_at < created_at,
                and_(Notification.created_at == created_at, Notification.id < item_id),
            )
        )
    rows = list(
        await db.scalars(
            query.options(selectinload(Notification.actor))
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(limit + 1)
        )
    )
    items = rows[:limit]
    return NotificationPage(
        items=[notification_out(item, item.actor) for item in items],
        next_cursor=(
            encode_cursor(items[-1].created_at, items[-1].id)
            if len(rows) > limit and items
            else None
        ),
        unread_count=await unread_count(db, user.id),
    )


def notification_not_found() -> NotFoundError:
    return NotFoundError("Notification not found", code="notification_not_found")


async def mark_read(db: AsyncSession, user: User, notification_id: uuid.UUID) -> NotificationOut:
    item = await db.scalar(
        select(Notification)
        .where(Notification.id == notification_id)
        .options(selectinload(Notification.actor))
    )
    # Someone else's notification looks the same as a missing one
    if item is None or item.user_id != user.id:
        raise notification_not_found()
    if not item.is_read:
        item.is_read = True
        await db.flush()
        add_user_event(
            db,
            "notification.read",
            user.id,
            user.id,
            {"ids": [str(item.id)], "unread_count": await unread_count(db, user.id)},
        )
        await db.commit()
    return notification_out(item, item.actor)


async def mark_all_read(db: AsyncSession, user: User) -> UnreadCount:
    result = await db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    if getattr(result, "rowcount", 0):
        add_user_event(db, "notification.read", user.id, user.id, {"all": True, "unread_count": 0})
    await db.commit()
    return UnreadCount(unread_count=0)
