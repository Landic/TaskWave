import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.workspace import UserPublic

CommentText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=5000),
    Field(description="Markdown; mentions are written as `@[Name](user:<uuid>)`"),
]


class CommentCreate(BaseModel):
    text: CommentText


class CommentUpdate(BaseModel):
    text: CommentText


class CommentOut(BaseModel):
    id: uuid.UUID
    card_id: uuid.UUID
    author: UserPublic | None = Field(description="null if the account no longer exists")
    text: str
    created_at: datetime
    edited_at: datetime | None = Field(description="Set when the text was changed")


class CommentPage(BaseModel):
    items: list[CommentOut] = Field(description="Newest first")
    next_cursor: str | None = Field(description="Pass as `cursor` for older comments")
