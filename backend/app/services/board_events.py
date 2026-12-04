"""Board channel events about boards and their people (ARCHITECTURE.md §9).

Open board sockets use them to refresh the board and to drop viewers who lost access.
"""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.events import add_event
from app.models import Board, Role, User
from app.schemas.workspace import UserPublic


def board_payload(board: Board) -> dict[str, Any]:
    """Board fields that are the same for every viewer."""
    return {
        "id": str(board.id),
        "title": board.title,
        "description": board.description,
        "background": board.background,
        "is_public": board.is_public,
        "is_archived": board.is_archived,
    }


async def workspace_board_ids(db: AsyncSession, workspace_id: uuid.UUID) -> list[uuid.UUID]:
    return list(await db.scalars(select(Board.id).where(Board.workspace_id == workspace_id)))


async def emit_to_workspace_boards(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    type_: str,
    actor_id: uuid.UUID | None,
    data: dict[str, Any],
) -> None:
    """Workspace membership is board access: every board of the workspace hears about it."""
    for board_id in await workspace_board_ids(db, workspace_id):
        add_event(db, type_, board_id, actor_id, data)


def member_joined(user: User, role: Role) -> dict[str, Any]:
    return {"user": UserPublic.model_validate(user).model_dump(mode="json"), "role": role.value}


def member_updated(user_id: uuid.UUID, role: Role) -> dict[str, Any]:
    return {"user_id": str(user_id), "role": role.value}


def member_removed(user_id: uuid.UUID) -> dict[str, Any]:
    return {"user_id": str(user_id)}
