import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.workspace import UserPublic


class AttachmentOut(BaseModel):
    id: uuid.UUID
    card_id: uuid.UUID
    filename: str
    size: int = Field(description="Bytes")
    content_type: str
    is_image: bool = Field(description="Can be shown inline and used as the card cover")
    url: str = Field(description="Signed download link, valid for at least a day")
    uploaded_by: UserPublic | None
    created_at: datetime
