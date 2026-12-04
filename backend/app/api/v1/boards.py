import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from redis.asyncio import Redis

from app.api.deps import CurrentUser, DbSession, require_board
from app.core.redis import get_redis
from app.realtime import presence
from app.schemas.activity import ActivityPage
from app.schemas.board import (
    BoardDetail,
    BoardMemberAdd,
    BoardMemberOut,
    BoardMemberRoleUpdate,
    BoardOut,
    BoardPresence,
    BoardUpdate,
)
from app.schemas.card import ArchivedItems, ListCreate, ListOut
from app.schemas.label import LabelCreate, LabelOut
from app.services import activity as activity_service
from app.services import boards as board_service
from app.services import labels as label_service
from app.services import lists as list_service
from app.services.authz import BoardAccess, BoardAction

router = APIRouter(prefix="/boards", tags=["boards"])

RedisClient = Annotated[Redis, Depends(get_redis)]

PublicViewer = Annotated[BoardAccess, require_board(BoardAction.VIEW, allow_anonymous=True)]
Viewer = Annotated[BoardAccess, require_board(BoardAction.VIEW)]
Editor = Annotated[BoardAccess, require_board(BoardAction.EDIT_CONTENT)]
Manager = Annotated[BoardAccess, require_board(BoardAction.MANAGE)]
MemberManager = Annotated[BoardAccess, require_board(BoardAction.MANAGE_MEMBERS)]


# Static paths go before /{board_id}
@router.get("/favorites", response_model=list[BoardOut], summary="My favorite boards")
async def list_favorites(user: CurrentUser, db: DbSession, redis: RedisClient) -> list[BoardOut]:
    return await presence.with_online_counts(redis, await board_service.list_favorites(db, user))


@router.get(
    "/shared",
    response_model=list[BoardOut],
    summary="Boards shared with me outside my workspaces",
)
async def list_shared(user: CurrentUser, db: DbSession, redis: RedisClient) -> list[BoardOut]:
    return await presence.with_online_counts(redis, await board_service.list_shared(db, user))


@router.get(
    "/{board_id}",
    response_model=BoardDetail,
    summary="Board with lists, cards and people (public boards are readable without signing in)",
)
async def get_board(access: PublicViewer, db: DbSession) -> BoardDetail:
    return await board_service.board_detail(db, access)


@router.get(
    "/{board_id}/presence",
    response_model=BoardPresence,
    summary="People with the board open (live updates come over /ws/boards/{board_id})",
)
async def get_presence(access: PublicViewer, redis: RedisClient) -> BoardPresence:
    return BoardPresence(users=await presence.online(redis, access.board.id))


@router.get(
    "/{board_id}/archive",
    response_model=ArchivedItems,
    summary="Archived lists and cards of the board",
)
async def get_archive(access: Viewer, db: DbSession) -> ArchivedItems:
    return await board_service.archived_items(db, access)


@router.get(
    "/{board_id}/activity",
    response_model=ActivityPage,
    summary="Board history, newest first (cursor pagination)",
)
async def get_board_activity(
    access: PublicViewer,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=activity_service.MAX_PAGE_SIZE)] = (
        activity_service.DEFAULT_PAGE_SIZE
    ),
    cursor: Annotated[str | None, Query(max_length=200)] = None,
) -> ActivityPage:
    return await activity_service.board_activity(db, access.board.id, limit=limit, cursor=cursor)


@router.post(
    "/{board_id}/lists",
    response_model=ListOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a list (at the end unless a neighbor is given)",
)
async def create_list(
    payload: ListCreate, access: Editor, user: CurrentUser, db: DbSession
) -> ListOut:
    return await list_service.create(db, access, user, payload)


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
    payload: BoardMemberAdd, access: MemberManager, user: CurrentUser, db: DbSession
) -> BoardMemberOut:
    return await board_service.add_member(db, access, user, payload.email, payload.role)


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


@router.get(
    "/{board_id}/labels",
    response_model=list[LabelOut],
    summary="Labels of the board (public boards are readable without signing in)",
)
async def list_labels(access: PublicViewer, db: DbSession) -> list[LabelOut]:
    return await label_service.list_labels(db, access.board.id)


@router.post(
    "/{board_id}/labels",
    response_model=LabelOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a label (the name may be empty: a color-only label)",
)
async def create_label(
    payload: LabelCreate, access: Editor, user: CurrentUser, db: DbSession
) -> LabelOut:
    return await label_service.create(db, access, user, payload)
