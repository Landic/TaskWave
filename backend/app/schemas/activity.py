import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.schemas.workspace import UserPublic


class ActivityOut(BaseModel):
    id: uuid.UUID
    board_id: uuid.UUID
    card_id: uuid.UUID | None
    action: str = Field(description='e.g. "card.moved", "list.created"')
    payload: dict[str, Any]
    user: UserPublic | None = Field(description="null when the account was deleted")
    created_at: datetime


class ActivityPage(BaseModel):
    items: list[ActivityOut]
    next_cursor: str | None = Field(description="Pass as `cursor` for the next page")
