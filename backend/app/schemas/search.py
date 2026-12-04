import uuid
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.card import CardPreview

DueFilter = Literal["overdue", "today", "week", "none"]


class SearchBoard(BaseModel):
    id: uuid.UUID
    title: str
    background: str


class SearchList(BaseModel):
    id: uuid.UUID
    title: str


class SearchHit(BaseModel):
    card: CardPreview
    board: SearchBoard
    list: SearchList
    matched_in: Literal["title", "description"]
    snippet: str = Field(description="Plain text around the match (the start of the description)")


class SearchPage(BaseModel):
    items: list[SearchHit]
    next_cursor: str | None
