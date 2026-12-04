"""Placing an item next to a neighbor (ARCHITECTURE.md §7, "position")."""

import uuid

from pydantic import BaseModel, Field


class Anchor(BaseModel):
    """Where to put the item: next to a neighbor. Neither field means "at the end"."""

    before_id: uuid.UUID | None = Field(default=None, description="Place directly before this item")
    after_id: uuid.UUID | None = Field(
        default=None, description="Place directly after this item (wins over before_id)"
    )
