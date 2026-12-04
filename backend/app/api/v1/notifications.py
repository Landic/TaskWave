import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, DbSession
from app.schemas.notification import NotificationOut, NotificationPage, UnreadCount
from app.services import notifications as notification_service

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get(
    "",
    response_model=NotificationPage,
    summary="My notifications, newest first (cursor pagination), with the unread count",
)
async def list_notifications(
    user: CurrentUser,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=notification_service.MAX_PAGE_SIZE)] = (
        notification_service.DEFAULT_PAGE_SIZE
    ),
    cursor: Annotated[str | None, Query(max_length=200)] = None,
    unread_only: bool = False,
) -> NotificationPage:
    return await notification_service.page(
        db, user, limit=limit, cursor=cursor, unread_only=unread_only
    )


@router.post("/read-all", response_model=UnreadCount, summary="Mark all my notifications read")
async def read_all(user: CurrentUser, db: DbSession) -> UnreadCount:
    return await notification_service.mark_all_read(db, user)


@router.post(
    "/{notification_id}/read", response_model=NotificationOut, summary="Mark a notification read"
)
async def read_one(notification_id: uuid.UUID, user: CurrentUser, db: DbSession) -> NotificationOut:
    return await notification_service.mark_read(db, user, notification_id)
