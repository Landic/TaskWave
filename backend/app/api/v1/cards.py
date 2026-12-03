from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.deps import CurrentUser, DbSession, require_card
from app.schemas.activity import ActivityPage
from app.schemas.card import CardMove, CardMoveOut, CardOut, CardUpdate
from app.services import activity as activity_service
from app.services import cards as card_service
from app.services.authz import BoardAction, CardAccess

router = APIRouter(prefix="/cards", tags=["cards"])

CardViewer = Annotated[CardAccess, require_card(BoardAction.VIEW, allow_anonymous=True)]
CardEditor = Annotated[CardAccess, require_card(BoardAction.EDIT_CONTENT)]


@router.get(
    "/{card_id}",
    response_model=CardOut,
    summary="Card (cards of public boards are readable without signing in)",
)
async def get_card(access: CardViewer) -> CardOut:
    return card_service.card_out(access.card)


@router.patch(
    "/{card_id}",
    response_model=CardOut,
    summary="Edit fields, archive or restore (null clears due_date, priority, cover_color)",
)
async def update_card(
    payload: CardUpdate, access: CardEditor, user: CurrentUser, db: DbSession
) -> CardOut:
    return await card_service.update_card(db, access, user, payload)


@router.delete("/{card_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a card")
async def delete_card(access: CardEditor, user: CurrentUser, db: DbSession) -> Response:
    await card_service.delete_card(db, access, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{card_id}/move",
    response_model=CardMoveOut,
    summary="Move within the list or to another list of the board (before_id / after_id)",
)
async def move_card(
    payload: CardMove, access: CardEditor, user: CurrentUser, db: DbSession
) -> CardMoveOut:
    return await card_service.move(db, access, user, payload)


@router.get(
    "/{card_id}/activity",
    response_model=ActivityPage,
    summary="Card history, newest first (cursor pagination)",
)
async def get_card_activity(
    access: CardViewer,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=activity_service.MAX_PAGE_SIZE)] = (
        activity_service.DEFAULT_PAGE_SIZE
    ),
    cursor: Annotated[str | None, Query(max_length=200)] = None,
) -> ActivityPage:
    return await activity_service.card_activity(db, access.card.id, limit=limit, cursor=cursor)
