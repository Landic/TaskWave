import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import Role
from app.schemas.user import Email

WorkspaceName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]


class UserPublic(BaseModel):
    """Another user as seen by teammates."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: str
    avatar_url: str | None


class WorkspaceCreate(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{"name": "Diploma Team"}]})

    name: WorkspaceName


class WorkspaceUpdate(BaseModel):
    name: WorkspaceName


class WorkspaceOut(BaseModel):
    id: uuid.UUID
    name: str
    is_personal: bool
    owner_id: uuid.UUID
    created_at: datetime
    my_role: Role = Field(description="Role of the current user in this workspace")
    members_count: int


class MemberOut(BaseModel):
    user: UserPublic
    role: Role
    joined_at: datetime


class MemberAdd(BaseModel):
    email: Email
    role: Role = Role.MEMBER


class MemberRoleUpdate(BaseModel):
    role: Role


class InvitationCreate(BaseModel):
    role: Role = Role.MEMBER


class InvitationOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    email: str | None = Field(description="Set for email invitations: only this address may accept")
    role: Role
    expires_at: datetime
    created_at: datetime
    token: str | None = Field(
        default=None, description="Returned only when the invitation is created"
    )
    url: str | None = Field(
        default=None, description="Path of the acceptance page, e.g. /invite/<token>"
    )


class MemberAddResult(BaseModel):
    """An existing user is added right away; anyone else gets an email invitation."""

    status: Literal["added", "invited"]
    member: MemberOut | None = None
    invitation: InvitationOut | None = None


class WorkspaceRef(BaseModel):
    id: uuid.UUID
    name: str


class InvitationPreview(BaseModel):
    workspace: WorkspaceRef
    role: Role
    invited_by: str | None
    email: str | None
    expires_at: datetime
