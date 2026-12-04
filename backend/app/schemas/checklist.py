import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.schemas.anchor import Anchor

ChecklistTitle = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
ItemText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class ChecklistCreate(Anchor):
    title: ChecklistTitle = "Checklist"


class ChecklistUpdate(Anchor):
    """Sending `before_id` or `after_id` (even null for "the end") moves the checklist."""

    title: ChecklistTitle | None = None


class ChecklistItemCreate(Anchor):
    text: ItemText


class ChecklistItemUpdate(Anchor):
    """Sending `before_id`, `after_id` or `checklist_id` moves the item (to another checklist
    of the same card with `checklist_id`)."""

    text: ItemText | None = None
    is_done: bool | None = None
    checklist_id: uuid.UUID | None = None


class ChecklistItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    checklist_id: uuid.UUID
    text: str
    is_done: bool
    position: float


class ChecklistOut(BaseModel):
    id: uuid.UUID
    card_id: uuid.UUID
    title: str
    position: float
    items: list[ChecklistItemOut] = Field(description="In order")


class CardChecklists(BaseModel):
    """Every checklist of the card after a change, so clients can replace them in one go."""

    card_id: uuid.UUID
    checklists: list[ChecklistOut]
