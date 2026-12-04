"""Workspaces and their members."""

import uuid
from typing import NoReturn

from sqlalchemy import case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import AppError, ConflictError, NotFoundError, PermissionDeniedError
from app.core.events import add_event
from app.models import Board, Card, Role, User, Workspace, WorkspaceMember
from app.schemas.workspace import MemberOut, UserPublic, WorkspaceOut
from app.services import board_events
from app.services.authz import WorkspaceAccess, can_assign_role
from app.storage.cleanup import delete_card_files

PERSONAL_WORKSPACE_NAME = "Personal"


def personal_workspace_error() -> AppError:
    return AppError("The personal workspace cannot be shared or deleted", code="personal_workspace")


def _last_owner() -> NoReturn:
    raise ConflictError("A workspace must keep at least one owner", code="last_owner")


async def members_count(db: AsyncSession, workspace_id: uuid.UUID) -> int:
    count = await db.scalar(
        select(func.count()).where(WorkspaceMember.workspace_id == workspace_id)
    )
    return count or 0


def to_out(workspace: Workspace, role: Role, count: int) -> WorkspaceOut:
    return WorkspaceOut(
        id=workspace.id,
        name=workspace.name,
        is_personal=workspace.is_personal,
        owner_id=workspace.owner_id,
        created_at=workspace.created_at,
        my_role=role,
        members_count=count,
    )


def member_to_out(member: WorkspaceMember) -> MemberOut:
    return MemberOut(
        user=UserPublic.model_validate(member.user), role=member.role, joined_at=member.joined_at
    )


async def list_for_user(db: AsyncSession, user: User) -> list[WorkspaceOut]:
    """Workspaces of the user: shared ones first, then the personal one."""
    counts = (
        select(WorkspaceMember.workspace_id, func.count().label("members"))
        .group_by(WorkspaceMember.workspace_id)
        .subquery()
    )
    rows = await db.execute(
        select(Workspace, WorkspaceMember.role, counts.c.members)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .join(counts, counts.c.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == user.id)
        .order_by(Workspace.is_personal, Workspace.created_at)
    )
    return [to_out(workspace, role, count) for workspace, role, count in rows]


async def create(db: AsyncSession, user: User, name: str, *, personal: bool = False) -> Workspace:
    workspace = Workspace(name=name, owner_id=user.id, is_personal=personal)
    db.add(workspace)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=Role.OWNER))
    await db.flush()
    return workspace


async def create_personal(db: AsyncSession, user: User) -> Workspace:
    return await create(db, user, PERSONAL_WORKSPACE_NAME, personal=True)


async def rename(db: AsyncSession, access: WorkspaceAccess, name: str) -> Workspace:
    access.workspace.name = name
    await db.commit()
    return access.workspace


async def delete_workspace(db: AsyncSession, access: WorkspaceAccess) -> None:
    if access.workspace.is_personal:
        raise personal_workspace_error()
    for board_id in await board_events.workspace_board_ids(db, access.workspace.id):
        add_event(db, "board.deleted", board_id, None, {"board_id": str(board_id)})
    await delete_card_files(
        db, Card.board_id.in_(select(Board.id).where(Board.workspace_id == access.workspace.id))
    )
    await db.delete(access.workspace)
    await db.commit()


async def list_members(db: AsyncSession, workspace_id: uuid.UUID) -> list[MemberOut]:
    rank = case(
        {Role.OWNER: 0, Role.ADMIN: 1, Role.MEMBER: 2, Role.VIEWER: 3},
        value=WorkspaceMember.role,
    )
    members = await db.scalars(
        select(WorkspaceMember)
        .join(User, User.id == WorkspaceMember.user_id)
        .options(selectinload(WorkspaceMember.user))
        .where(WorkspaceMember.workspace_id == workspace_id)
        .order_by(rank, User.name)
    )
    return [member_to_out(member) for member in members]


async def _get_member(
    db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID, *, lock: bool = False
) -> WorkspaceMember:
    query = (
        select(WorkspaceMember)
        .options(selectinload(WorkspaceMember.user))
        .where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id)
    )
    if lock:
        query = query.with_for_update()
    member = await db.scalar(query)
    if member is None:
        raise NotFoundError("Member not found", code="member_not_found")
    return member


async def _owners_count(db: AsyncSession, workspace_id: uuid.UUID) -> int:
    # Lock the owner rows so two concurrent demotions cannot remove the last owner
    owners = await db.scalars(
        select(WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.role == Role.OWNER)
        .with_for_update()
    )
    return len(owners.all())


async def add_member(
    db: AsyncSession, workspace_id: uuid.UUID, user: User, role: Role
) -> WorkspaceMember:
    """Adds a user (the caller has checked permissions). Raises 409 if already a member."""
    existing = await db.get(WorkspaceMember, (workspace_id, user.id))
    if existing is not None:
        raise ConflictError("This user is already a member", code="already_member")
    member = WorkspaceMember(workspace_id=workspace_id, user_id=user.id, role=role)
    db.add(member)
    await board_events.emit_to_workspace_boards(
        db, workspace_id, "member.joined", None, board_events.member_joined(user, role)
    )
    await db.flush()
    await db.refresh(member, ["joined_at"])
    member.user = user
    return member


async def change_role(
    db: AsyncSession, access: WorkspaceAccess, actor: User, user_id: uuid.UUID, role: Role
) -> MemberOut:
    member = await _get_member(db, access.workspace.id, user_id, lock=True)
    if not can_assign_role(access.role, member.role, role):
        raise PermissionDeniedError("You cannot assign a role higher than your own")
    demotes_owner = member.role is Role.OWNER and role is not Role.OWNER
    if demotes_owner and await _owners_count(db, access.workspace.id) <= 1:
        _last_owner()
    member.role = role
    await board_events.emit_to_workspace_boards(
        db,
        access.workspace.id,
        "member.updated",
        actor.id,
        board_events.member_updated(user_id, role),
    )
    await db.commit()
    return member_to_out(member)


async def remove_member(
    db: AsyncSession, access: WorkspaceAccess, actor: User, user_id: uuid.UUID
) -> None:
    """Removes a member; removing yourself means leaving the workspace."""
    member = await _get_member(db, access.workspace.id, user_id, lock=True)
    if user_id != actor.id and not can_assign_role(access.role, member.role, member.role):
        raise PermissionDeniedError("You cannot remove this member")
    if member.role is Role.OWNER and await _owners_count(db, access.workspace.id) <= 1:
        _last_owner()
    await db.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == access.workspace.id, WorkspaceMember.user_id == user_id
        )
    )
    await board_events.emit_to_workspace_boards(
        db, access.workspace.id, "member.removed", actor.id, board_events.member_removed(user_id)
    )
    await db.commit()
