"""Lists (board columns), cards and moves."""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from app.models import Priority
from app.schemas.anchor import Anchor
from app.schemas.attachment import AttachmentOut
from app.schemas.checklist import ChecklistOut
from app.schemas.label import LabelOut
from app.schemas.workspace import UserPublic

__all__ = ["Anchor"]

ListTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
CardTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
# Markdown
CardDescription = Annotated[str, StringConstraints(max_length=20000)]
CoverColor = Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$")]
WipLimit = Annotated[int, Field(ge=1, le=1000)]
# Must carry a timezone so every user sees the same moment
DueDate = Annotated[AwareDatetime, Field(description="Date and time with a timezone offset")]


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


# Responses always carry fields that have defaults: mark them required in the output schema
_OUTPUT = ConfigDict(json_schema_serialization_defaults_required=True)


class CardPreview(BaseModel):
    """A card as shown on the board."""

    model_config = _OUTPUT

    id: uuid.UUID
    list_id: uuid.UUID
    title: str
    position: float
    due_date: datetime | None
    priority: Priority | None
    cover_url: str | None = Field(default=None, description="Signed link of the cover image")
    cover_color: str | None
    has_description: bool
    is_archived: bool
    label_ids: list[uuid.UUID] = Field(default_factory=list)
    member_ids: list[uuid.UUID] = Field(default_factory=list, description="Assignees")
    checklist_done: int = Field(default=0, description="Done items in all checklists")
    checklist_total: int = 0
    comments_count: int = 0
    attachments_count: int = 0


class ListWithCards(ListOut):
    cards: list[CardPreview]


class CardCreate(Anchor):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"title": "Write the spec", "priority": "high", "due_date": "2026-12-20T18:00:00Z"}
            ]
        }
    )

    title: CardTitle
    description: CardDescription = ""
    due_date: DueDate | None = None
    priority: Priority | None = None
    cover_color: CoverColor | None = None


class CardUpdate(BaseModel):
    """Only the sent fields change. `null` clears due_date, priority and the cover fields."""

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"description": "## Scope\n- [ ] Login form", "due_date": None}]
        }
    )

    title: CardTitle | None = None
    description: CardDescription | None = None
    due_date: DueDate | None = None
    priority: Priority | None = None
    cover_color: CoverColor | None = Field(
        default=None, description="A color cover; replaces an image cover"
    )
    cover_attachment_id: uuid.UUID | None = Field(
        default=None, description="An image attachment of the card as the cover; replaces a color"
    )
    is_archived: bool | None = Field(default=None, description="Archive or restore the card")


class CardOut(BaseModel):
    model_config = _OUTPUT

    id: uuid.UUID
    board_id: uuid.UUID
    list_id: uuid.UUID
    title: str
    description: str
    position: float
    due_date: datetime | None
    priority: Priority | None
    cover_url: str | None = Field(default=None, description="Signed link of the cover image")
    cover_attachment_id: uuid.UUID | None
    cover_color: str | None
    is_archived: bool
    archived_at: datetime | None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    labels: list[LabelOut] = Field(default_factory=list)
    members: list[UserPublic] = Field(default_factory=list, description="Assignees")
    checklists: list[ChecklistOut] = Field(default_factory=list)
    attachments: list[AttachmentOut] = Field(default_factory=list, description="Newest first")
    comments_count: int = 0


class CardMove(Anchor):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "list_id": "0b6f3d4e-8c1a-4a57-9a52-3f1c2d9e7b10",
                    "after_id": "5d2e9a61-77f4-4c0b-8e1d-2a6b9c3f4d51",
                }
            ]
        }
    )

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
