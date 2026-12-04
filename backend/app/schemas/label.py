import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints

from app.models import LabelColor

LabelName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)]


class LabelCreate(BaseModel):
    name: LabelName = ""
    color: LabelColor


class LabelUpdate(BaseModel):
    name: LabelName | None = None
    color: LabelColor | None = None


class LabelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    board_id: uuid.UUID
    name: str
    color: LabelColor
