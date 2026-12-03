from typing import Annotated

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentUser, DbSession, require_list
from app.schemas.card import CardCreate, CardOut, ListOut, ListUpdate
from app.services import cards as card_service
from app.services import lists as list_service
from app.services.authz import BoardAction, ListAccess

router = APIRouter(prefix="/lists", tags=["lists"])

ListEditor = Annotated[ListAccess, require_list(BoardAction.EDIT_CONTENT)]


@router.patch(
    "/{list_id}",
    response_model=ListOut,
    summary="Rename, set the WIP limit, archive or restore, move (before_id / after_id)",
)
async def update_list(
    payload: ListUpdate, access: ListEditor, user: CurrentUser, db: DbSession
) -> ListOut:
    return await list_service.update_list(db, access, user, payload)


@router.delete(
    "/{list_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a list with its cards",
)
async def delete_list(access: ListEditor, user: CurrentUser, db: DbSession) -> Response:
    await list_service.delete_list(db, access, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{list_id}/cards",
    response_model=CardOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a card (at the end of the list unless a neighbor is given)",
)
async def create_card(
    payload: CardCreate, access: ListEditor, user: CurrentUser, db: DbSession
) -> CardOut:
    return await card_service.create(db, access, user, payload)
