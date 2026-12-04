import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.schemas.workspace import UserPublic


class NotificationOut(BaseModel):
    id: uuid.UUID
    type: str = Field(
        description='"card.assigned", "workspace.added", "workspace.joined", "board.added"; '
        'later "comment.mentioned", "card.due_soon"'
    )
    actor: UserPublic | None = Field(description="Who caused it; null for system notifications")
    payload: dict[str, Any] = Field(description="Names and ids for the text and the link")
    is_read: bool
    created_at: datetime


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    next_cursor: str | None = Field(description="Pass as `cursor` for the next page")
    unread_count: int


class UnreadCount(BaseModel):
    unread_count: int
