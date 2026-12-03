"""Boards, favorites and board members."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import ColumnElement, delete, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import AppError, ConflictError, NotFoundError, PermissionDeniedError
from app.models import Board, BoardFavorite, BoardMember, Role, User, Workspace, WorkspaceMember
from app.schemas.board import BoardCreate, BoardMemberOut, BoardOut, BoardUpdate
from app.schemas.workspace import UserPublic
from app.services.authz import (
    BoardAccess,
    BoardAction,
    WorkspaceAccess,
    board_roles_for,
    can_assign_role,
    can_board,
    load_workspace,
)


async def _favorite_ids(
    db: AsyncSession, user: User | None, board_ids: Sequence[uuid.UUID]
) -> set[uuid.UUID]:
    if user is None or not board_ids:
        return set()
    rows = await db.scalars(
        select(BoardFavorite.board_id).where(
            BoardFavorite.user_id == user.id, BoardFavorite.board_id.in_(board_ids)
        )
    )
    return set(rows)


def _to_out(
    board: Board, workspace_name: str, role: Role, user: User | None, is_favorite: bool
) -> BoardOut:
    is_creator = user is not None and board.created_by == user.id
    return BoardOut(
        id=board.id,
        workspace_id=board.workspace_id,
        workspace_name=workspace_name,
        title=board.title,
        description=board.description,
        background=board.background,
        is_public=board.is_public,
        is_archived=board.is_archived,
        archived_at=board.archived_at,
        created_by=board.created_by,
        created_at=board.created_at,
        updated_at=board.updated_at,
        my_role=role,
        is_favorite=is_favorite,
        can_manage=user is not None and can_board(role, BoardAction.MANAGE, is_creator=is_creator),
    )


async def _many_to_out(
    db: AsyncSession, user: User | None, rows: Sequence[tuple[Board, str]]
) -> list[BoardOut]:
    """Serializes boards with roles and favorite flags in a fixed number of queries."""
    boards = [board for board, _ in rows]
    roles = await board_roles_for(db, user.id if user else None, boards)
    favorites = await _favorite_ids(db, user, [board.id for board in boards])
    return [
        _to_out(board, name, roles[board.id], user, board.id in favorites)
        for board, name in rows
        if board.id in roles
    ]


async def board_out(db: AsyncSession, access: BoardAccess) -> BoardOut:
    workspace = await load_workspace(db, access.board.workspace_id)
    favorites = await _favorite_ids(db, access.user, [access.board.id])
    return _to_out(
        access.board, workspace.name, access.role, access.user, access.board.id in favorites
    )


async def list_in_workspace(
    db: AsyncSession, access: WorkspaceAccess, user: User, *, archived: bool
) -> list[BoardOut]:
    boards = await db.scalars(
        select(Board)
        .where(Board.workspace_id == access.workspace.id, Board.is_archived.is_(archived))
        .order_by(Board.archived_at.desc() if archived else Board.created_at, Board.title)
    )
    return await _many_to_out(db, user, [(board, access.workspace.name) for board in boards])


async def create(
    db: AsyncSession, access: WorkspaceAccess, user: User, payload: BoardCreate
) -> BoardOut:
    board = Board(
        workspace_id=access.workspace.id,
        title=payload.title,
        description=payload.description,
        background=payload.background,
        is_public=payload.is_public,
        created_by=user.id,
    )
    db.add(board)
    await db.commit()
    await db.refresh(board)
    return _to_out(board, access.workspace.name, access.role, user, is_favorite=False)


async def update(db: AsyncSession, access: BoardAccess, payload: BoardUpdate) -> BoardOut:
    board = access.board
    # null means "leave unchanged" for every field
    changes = payload.model_dump(exclude_unset=True, exclude_none=True)
    archived = changes.pop("is_archived", None)
    if archived is not None and archived != board.is_archived:
        board.is_archived = archived
        board.archived_at = datetime.now(UTC) if archived else None
    for field, value in changes.items():
        setattr(board, field, value)
    await db.commit()
    await db.refresh(board)
    return await board_out(db, access)


async def delete_board(db: AsyncSession, access: BoardAccess) -> None:
    await db.delete(access.board)
    await db.commit()


def _accessible_to(user: User) -> ColumnElement[bool]:
    """SQL condition: the board is visible to the user."""
    return or_(
        Board.workspace_id.in_(
            select(WorkspaceMember.workspace_id).where(WorkspaceMember.user_id == user.id)
        ),
        Board.id.in_(select(BoardMember.board_id).where(BoardMember.user_id == user.id)),
        Board.is_public.is_(True),
    )


async def list_favorites(db: AsyncSession, user: User) -> list[BoardOut]:
    rows = await db.execute(
        select(Board, Workspace.name)
        .join(BoardFavorite, BoardFavorite.board_id == Board.id)
        .join(Workspace, Workspace.id == Board.workspace_id)
        .where(BoardFavorite.user_id == user.id, Board.is_archived.is_(False), _accessible_to(user))
        .order_by(BoardFavorite.created_at, Board.title)
    )
    return await _many_to_out(db, user, [(board, name) for board, name in rows])


async def list_shared(db: AsyncSession, user: User) -> list[BoardOut]:
    """Boards the user was added to directly, outside their workspaces."""
    rows = await db.execute(
        select(Board, Workspace.name)
        .join(BoardMember, BoardMember.board_id == Board.id)
        .join(Workspace, Workspace.id == Board.workspace_id)
        .where(
            BoardMember.user_id == user.id,
            Board.is_archived.is_(False),
            Board.workspace_id.not_in(
                select(WorkspaceMember.workspace_id).where(WorkspaceMember.user_id == user.id)
            ),
        )
        .order_by(Board.title)
    )
    return await _many_to_out(db, user, [(board, name) for board, name in rows])


async def set_favorite(db: AsyncSession, access: BoardAccess, user: User, favorite: bool) -> None:
    if favorite:
        await db.execute(
            insert(BoardFavorite)
            .values(user_id=user.id, board_id=access.board.id)
            .on_conflict_do_nothing()
        )
    else:
        await db.execute(
            delete(BoardFavorite).where(
                BoardFavorite.user_id == user.id, BoardFavorite.board_id == access.board.id
            )
        )
    await db.commit()


# --- Board members (access to a single board) ---------------------------------------------


def _member_out(member: BoardMember) -> BoardMemberOut:
    return BoardMemberOut(
        user=UserPublic.model_validate(member.user), role=member.role, added_at=member.added_at
    )


def _check_board_role(access: BoardAccess, current: Role | None, new: Role) -> None:
    if new is Role.OWNER:
        raise AppError("Board members can be admins, members or viewers", code="invalid_role")
    if not can_assign_role(access.role, current, new):
        raise PermissionDeniedError("You cannot assign a role higher than your own")


async def list_members(db: AsyncSession, access: BoardAccess) -> list[BoardMemberOut]:
    members = await db.scalars(
        select(BoardMember)
        .join(User, User.id == BoardMember.user_id)
        .options(selectinload(BoardMember.user))
        .where(BoardMember.board_id == access.board.id)
        .order_by(User.name)
    )
    return [_member_out(member) for member in members]


async def _get_member(db: AsyncSession, board_id: uuid.UUID, user_id: uuid.UUID) -> BoardMember:
    member = await db.scalar(
        select(BoardMember)
        .options(selectinload(BoardMember.user))
        .where(BoardMember.board_id == board_id, BoardMember.user_id == user_id)
    )
    if member is None:
        raise NotFoundError("Member not found", code="member_not_found")
    return member


async def add_member(
    db: AsyncSession, access: BoardAccess, email: str, role: Role
) -> BoardMemberOut:
    _check_board_role(access, None, role)
    user = await db.scalar(select(User).where(User.email == email.lower()))
    if user is None:
        raise NotFoundError("No user with this email", code="user_not_found")
    if await db.get(BoardMember, (access.board.id, user.id)) is not None:
        raise ConflictError("This user is already a board member", code="already_member")
    member = BoardMember(board_id=access.board.id, user_id=user.id, role=role)
    db.add(member)
    await db.commit()
    await db.refresh(member, ["added_at"])
    member.user = user
    return _member_out(member)


async def change_member_role(
    db: AsyncSession, access: BoardAccess, user_id: uuid.UUID, role: Role
) -> BoardMemberOut:
    member = await _get_member(db, access.board.id, user_id)
    _check_board_role(access, member.role, role)
    member.role = role
    await db.commit()
    return _member_out(member)


async def remove_member(
    db: AsyncSession, access: BoardAccess, actor: User, user_id: uuid.UUID
) -> None:
    """Removes a board member; removing yourself means leaving the board."""
    member = await _get_member(db, access.board.id, user_id)
    if user_id != actor.id and not can_assign_role(access.role, member.role, member.role):
        raise PermissionDeniedError("You cannot remove this member")
    await db.delete(member)
    await db.commit()
