"""Lists (board columns), cards and moves."""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints

from app.models import Priority

ListTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
CardTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
# Markdown
CardDescription = Annotated[str, StringConstraints(max_length=20000)]
CoverColor = Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$")]
WipLimit = Annotated[int, Field(ge=1, le=1000)]
# Must carry a timezone so every user sees the same moment
DueDate = Annotated[AwareDatetime, Field(description="Date and time with a timezone offset")]


class Anchor(BaseModel):
    """Where to put the item: next to a neighbor. Neither field means "at the end"."""

    before_id: uuid.UUID | None = Field(default=None, description="Place directly before this item")
    after_id: uuid.UUID | None = Field(
        default=None, description="Place directly after this item (wins over before_id)"
    )


class ListCreate(Anchor):
    title: ListTitle
    wip_limit: WipLimit | None = None


class ListUpdate(Anchor):
    """Only the sent fields change. `wip_limit: null` removes the limit; sending `before_id` or
    `after_id` (even null for "the end") moves the list."""

    title: ListTitle | None = None
    wip_limit: WipLimit | None = None
    is_archived: bool | None = None


class ListOut(BaseModel):
    id: uuid.UUID
    board_id: uuid.UUID
    title: str
    position: float
    wip_limit: int | None
    is_archived: bool
    created_at: datetime


class CardPreview(BaseModel):
    """A card as shown on the board."""

    id: uuid.UUID
    list_id: uuid.UUID
    title: str
    position: float
    due_date: datetime | None
    priority: Priority | None
    cover_url: str | None
    cover_color: str | None
    has_description: bool
    is_archived: bool


class ListWithCards(ListOut):
    cards: list[CardPreview]


class CardCreate(Anchor):
    title: CardTitle
    description: CardDescription = ""
    due_date: DueDate | None = None
    priority: Priority | None = None
    cover_color: CoverColor | None = None


class CardUpdate(BaseModel):
    """Only the sent fields change. `null` clears due_date, priority and cover_color."""

    title: CardTitle | None = None
    description: CardDescription | None = None
    due_date: DueDate | None = None
    priority: Priority | None = None
    cover_color: CoverColor | None = None
    is_archived: bool | None = Field(default=None, description="Archive or restore the card")


class CardOut(BaseModel):
    id: uuid.UUID
    board_id: uuid.UUID
    list_id: uuid.UUID
    title: str
    description: str
    position: float
    due_date: datetime | None
    priority: Priority | None
    cover_url: str | None
    cover_color: str | None
    is_archived: bool
    archived_at: datetime | None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime


class CardMove(Anchor):
    list_id: uuid.UUID = Field(description="Target list on the same board")


class PositionOut(BaseModel):
    id: uuid.UUID
    position: float


class CardMoveOut(BaseModel):
    card: CardOut
    renumbered: list[PositionOut] = Field(
        description="New positions of other cards in the target list when it had to be renumbered"
    )


class ArchivedCard(CardPreview):
    list_title: str


class ArchivedItems(BaseModel):
    lists: list[ListOut]
    cards: list[ArchivedCard]
