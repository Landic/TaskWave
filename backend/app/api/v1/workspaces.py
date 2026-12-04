import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from redis.asyncio import Redis

from app.api.deps import CurrentUser, DbSession, require_workspace
from app.core.rate_limit import limit_by_ip
from app.core.redis import get_redis
from app.models import Role
from app.realtime import presence
from app.schemas.board import BoardCreate, BoardOut
from app.schemas.workspace import (
    InvitationCreate,
    InvitationOut,
    MemberAdd,
    MemberAddResult,
    MemberOut,
    MemberRoleUpdate,
    WorkspaceCreate,
    WorkspaceOut,
    WorkspaceUpdate,
)
from app.services import boards as board_service
from app.services import invitations as invitation_service
from app.services import workspaces as workspace_service
from app.services.authz import WorkspaceAccess, WorkspaceAction

router = APIRouter(prefix="/workspaces", tags=["workspaces"])

Viewer = Annotated[WorkspaceAccess, require_workspace(WorkspaceAction.VIEW)]
BoardCreator = Annotated[WorkspaceAccess, require_workspace(WorkspaceAction.CREATE_BOARD)]
MemberManager = Annotated[WorkspaceAccess, require_workspace(WorkspaceAction.MANAGE_MEMBERS)]
Renamer = Annotated[WorkspaceAccess, require_workspace(WorkspaceAction.RENAME)]
Deleter = Annotated[WorkspaceAccess, require_workspace(WorkspaceAction.DELETE)]


async def _out(db: DbSession, access: WorkspaceAccess) -> WorkspaceOut:
    count = await workspace_service.members_count(db, access.workspace.id)
    return workspace_service.to_out(access.workspace, access.role, count)


@router.get("", response_model=list[WorkspaceOut], summary="My workspaces")
async def list_workspaces(user: CurrentUser, db: DbSession) -> list[WorkspaceOut]:
    return await workspace_service.list_for_user(db, user)


@router.post(
    "",
    response_model=WorkspaceOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a workspace (you become its owner)",
)
async def create_workspace(
    payload: WorkspaceCreate, user: CurrentUser, db: DbSession
) -> WorkspaceOut:
    workspace = await workspace_service.create(db, user, payload.name)
    await db.commit()
    return workspace_service.to_out(workspace, Role.OWNER, 1)


@router.get("/{workspace_id}", response_model=WorkspaceOut, summary="Workspace")
async def get_workspace(access: Viewer, db: DbSession) -> WorkspaceOut:
    return await _out(db, access)


@router.patch("/{workspace_id}", response_model=WorkspaceOut, summary="Rename (owner, admin)")
async def update_workspace(
    payload: WorkspaceUpdate, access: Renamer, db: DbSession
) -> WorkspaceOut:
    await workspace_service.rename(db, access, payload.name)
    return await _out(db, access)


@router.delete(
    "/{workspace_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete with all boards (owner only)",
)
async def delete_workspace(access: Deleter, db: DbSession) -> Response:
    await workspace_service.delete_workspace(db, access)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Members ---------------------------------------------------------------------------------


@router.get("/{workspace_id}/members", response_model=list[MemberOut], summary="Members")
async def list_members(access: Viewer, db: DbSession) -> list[MemberOut]:
    return await workspace_service.list_members(db, access.workspace.id)


@router.post(
    "/{workspace_id}/members",
    response_model=MemberAddResult,
    status_code=status.HTTP_201_CREATED,
    summary="Invite by email: existing users join at once, others get an invitation",
    dependencies=[Depends(limit_by_ip("invite", limit=60, window_seconds=3600))],
)
async def add_member(
    payload: MemberAdd, access: MemberManager, user: CurrentUser, db: DbSession
) -> MemberAddResult:
    return await invitation_service.invite_by_email(db, access, user, payload.email, payload.role)


@router.patch(
    "/{workspace_id}/members/{user_id}",
    response_model=MemberOut,
    summary="Change a member's role (up to your own)",
)
async def change_member_role(
    user_id: uuid.UUID,
    payload: MemberRoleUpdate,
    access: MemberManager,
    user: CurrentUser,
    db: DbSession,
) -> MemberOut:
    return await workspace_service.change_role(db, access, user, user_id, payload.role)


@router.delete(
    "/{workspace_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a member, or leave when user_id is your own id",
)
async def remove_member(
    user_id: uuid.UUID, access: Viewer, user: CurrentUser, db: DbSession
) -> Response:
    await workspace_service.remove_member(db, access, user, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Invitation links --------------------------------------------------------------------------


@router.get(
    "/{workspace_id}/invitations",
    response_model=list[InvitationOut],
    summary="Pending invitations",
)
async def list_invitations(access: MemberManager, db: DbSession) -> list[InvitationOut]:
    return await invitation_service.list_pending(db, access)


@router.post(
    "/{workspace_id}/invitations",
    response_model=InvitationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create an invitation link (the token is returned once)",
)
async def create_invitation(
    payload: InvitationCreate, access: MemberManager, user: CurrentUser, db: DbSession
) -> InvitationOut:
    return await invitation_service.create_link(db, access, user, payload.role)


@router.delete(
    "/{workspace_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke an invitation",
)
async def revoke_invitation(
    invitation_id: uuid.UUID, access: MemberManager, db: DbSession
) -> Response:
    await invitation_service.revoke(db, access, invitation_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Boards ------------------------------------------------------------------------------------


@router.get(
    "/{workspace_id}/boards",
    response_model=list[BoardOut],
    summary="Boards of the workspace (?archived=true for the archive)",
)
async def list_boards(
    access: Viewer,
    user: CurrentUser,
    db: DbSession,
    redis: Annotated[Redis, Depends(get_redis)],
    archived: Annotated[bool, Query(description="Archived boards instead of active ones")] = False,
) -> list[BoardOut]:
    boards = await board_service.list_in_workspace(db, access, user, archived=archived)
    return await presence.with_online_counts(redis, boards)


@router.post(
    "/{workspace_id}/boards",
    response_model=BoardOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a board",
)
async def create_board(
    payload: BoardCreate, access: BoardCreator, user: CurrentUser, db: DbSession
) -> BoardOut:
    return await board_service.create(db, access, user, payload)
