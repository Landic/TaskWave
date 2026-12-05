import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import Role
from app.models.board import DEFAULT_BOARD_BACKGROUND
from app.schemas.card import ListWithCards
from app.schemas.label import LabelOut
from app.schemas.user import Email
from app.schemas.workspace import UserPublic

BoardTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
BoardDescription = Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)]
# A palette color or an image URL
Background = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        max_length=500,
        pattern=r"^(color:#[0-9A-Fa-f]{6}|image:https?://\S+)$",
    ),
]


class BoardCreate(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"title": "Launch plan", "background": "color:#1F8A5B", "is_public": False}
            ]
        }
    )

    title: BoardTitle
    description: BoardDescription = ""
    background: Background = DEFAULT_BOARD_BACKGROUND
    is_public: bool = False


class BoardUpdate(BaseModel):
    title: BoardTitle | None = None
    description: BoardDescription | None = None
    background: Background | None = None
    is_public: bool | None = None
    is_archived: bool | None = Field(default=None, description="Archive or restore the board")


class BoardOut(BaseModel):
    # Defaulted fields are always present in responses: mark them required in OpenAPI
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    workspace_name: str
    title: str
    description: str
    background: str
    is_public: bool
    is_archived: bool
    archived_at: datetime | None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    my_role: Role = Field(description="Effective role; viewer for signed-out visitors")
    is_favorite: bool
    can_manage: bool = Field(description="Whether the current user may change board settings")
    cards_count: int = Field(description="Cards that are not archived (in lists not archived)")
    online_count: int = Field(0, description="People with the board open right now")


class PresenceUser(BaseModel):
    id: uuid.UUID
    name: str
    avatar_url: str | None


class BoardPresence(BaseModel):
    users: list[PresenceUser]


class BoardMemberOut(BaseModel):
    user: UserPublic
    role: Role
    added_at: datetime


class BoardMemberAdd(BaseModel):
    email: Email
    role: Role = Role.MEMBER


class BoardMemberRoleUpdate(BaseModel):
    role: Role


class BoardPerson(BaseModel):
    """Someone with access to the board: workspace members and board members."""

    user: UserPublic
    role: Role


class BoardDetail(BoardOut):
    lists: list[ListWithCards] = Field(description="Lists and cards that are not archived")
    members: list[BoardPerson]
    labels: list[LabelOut] = Field(description="All labels of the board")
