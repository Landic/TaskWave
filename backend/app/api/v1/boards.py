import uuid
from typing import Annotated

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentUser, DbSession, require_board
from app.schemas.board import (
    BoardMemberAdd,
    BoardMemberOut,
    BoardMemberRoleUpdate,
    BoardOut,
    BoardUpdate,
)
from app.services import boards as board_service
from app.services.authz import BoardAccess, BoardAction

router = APIRouter(prefix="/boards", tags=["boards"])

PublicViewer = Annotated[BoardAccess, require_board(BoardAction.VIEW, allow_anonymous=True)]
Viewer = Annotated[BoardAccess, require_board(BoardAction.VIEW)]
Manager = Annotated[BoardAccess, require_board(BoardAction.MANAGE)]
MemberManager = Annotated[BoardAccess, require_board(BoardAction.MANAGE_MEMBERS)]


# Static paths go before /{board_id}
@router.get("/favorites", response_model=list[BoardOut], summary="My favorite boards")
async def list_favorites(user: CurrentUser, db: DbSession) -> list[BoardOut]:
    return await board_service.list_favorites(db, user)


@router.get(
    "/shared",
    response_model=list[BoardOut],
    summary="Boards shared with me outside my workspaces",
)
async def list_shared(user: CurrentUser, db: DbSession) -> list[BoardOut]:
    return await board_service.list_shared(db, user)


@router.get(
    "/{board_id}",
    response_model=BoardOut,
    summary="Board (public boards are readable without signing in)",
)
async def get_board(access: PublicViewer, db: DbSession) -> BoardOut:
    return await board_service.board_out(db, access)


@router.patch(
    "/{board_id}",
    response_model=BoardOut,
    summary="Update settings, visibility, archive or restore",
)
async def update_board(payload: BoardUpdate, access: Manager, db: DbSession) -> BoardOut:
    return await board_service.update(db, access, payload)


@router.delete("/{board_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a board")
async def delete_board(access: Manager, db: DbSession) -> Response:
    await board_service.delete_board(db, access)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/{board_id}/favorite", status_code=status.HTTP_204_NO_CONTENT, summary="Add to favorites"
)
async def add_favorite(access: Viewer, user: CurrentUser, db: DbSession) -> Response:
    await board_service.set_favorite(db, access, user, favorite=True)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{board_id}/favorite",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove from favorites",
)
async def remove_favorite(access: Viewer, user: CurrentUser, db: DbSession) -> Response:
    await board_service.set_favorite(db, access, user, favorite=False)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Board members ----------------------------------------------------------------------------


@router.get("/{board_id}/members", response_model=list[BoardMemberOut], summary="Board members")
async def list_members(access: Viewer, db: DbSession) -> list[BoardMemberOut]:
    return await board_service.list_members(db, access)


@router.post(
    "/{board_id}/members",
    response_model=BoardMemberOut,
    status_code=status.HTTP_201_CREATED,
    summary="Give an existing user access to this board",
)
async def add_member(
    payload: BoardMemberAdd, access: MemberManager, db: DbSession
) -> BoardMemberOut:
    return await board_service.add_member(db, access, payload.email, payload.role)


@router.patch(
    "/{board_id}/members/{user_id}",
    response_model=BoardMemberOut,
    summary="Change a board member's role",
)
async def change_member_role(
    user_id: uuid.UUID, payload: BoardMemberRoleUpdate, access: MemberManager, db: DbSession
) -> BoardMemberOut:
    return await board_service.change_member_role(db, access, user_id, payload.role)


@router.delete(
    "/{board_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a board member, or leave the board",
)
async def remove_member(
    user_id: uuid.UUID, access: Viewer, user: CurrentUser, db: DbSession
) -> Response:
    await board_service.remove_member(db, access, user, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
