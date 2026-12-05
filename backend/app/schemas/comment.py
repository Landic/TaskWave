import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.schemas.workspace import UserPublic

CommentText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=5000),
    Field(description="Markdown; mentions are written as `@[Name](user:<uuid>)`"),
]


class CommentCreate(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"text": "Please review, @[Boris](user:2b27b0a7-03ea-4015-810a-0cc48afbea6f)"}
            ]
        }
    )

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
