import uuid
from typing import Annotated

from fastapi import APIRouter, File, Query, Response, UploadFile, status

from app.api.deps import CurrentUser, DbSession, require_card
from app.schemas.activity import ActivityPage
from app.schemas.attachment import AttachmentOut
from app.schemas.card import CardMove, CardMoveOut, CardOut, CardUpdate
from app.schemas.checklist import CardChecklists, ChecklistCreate
from app.schemas.comment import CommentCreate, CommentOut, CommentPage
from app.services import activity as activity_service
from app.services import attachments as attachment_service
from app.services import cards as card_service
from app.services import checklists as checklist_service
from app.services import comments as comment_service
from app.services.authz import BoardAction, CardAccess

router = APIRouter(prefix="/cards", tags=["cards"])

CardViewer = Annotated[CardAccess, require_card(BoardAction.VIEW, allow_anonymous=True)]
CardEditor = Annotated[CardAccess, require_card(BoardAction.EDIT_CONTENT)]
CardCommenter = Annotated[CardAccess, require_card(BoardAction.COMMENT)]


@router.get(
    "/{card_id}",
    response_model=CardOut,
    summary="Card (cards of public boards are readable without signing in)",
)
async def get_card(access: CardViewer, db: DbSession) -> CardOut:
    return await card_service.card_out(db, access.card)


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


@router.put(
    "/{card_id}/labels/{label_id}",
    response_model=CardOut,
    summary="Put a label of the board on the card (idempotent)",
)
async def add_label(
    label_id: uuid.UUID, access: CardEditor, user: CurrentUser, db: DbSession
) -> CardOut:
    return await card_service.add_label(db, access, user, label_id)


@router.delete(
    "/{card_id}/labels/{label_id}",
    response_model=CardOut,
    summary="Take a label off the card (idempotent)",
)
async def remove_label(
    label_id: uuid.UUID, access: CardEditor, user: CurrentUser, db: DbSession
) -> CardOut:
    return await card_service.remove_label(db, access, user, label_id)


@router.put(
    "/{card_id}/members/{user_id}",
    response_model=CardOut,
    summary="Assign a workspace or board member to the card (idempotent; notifies them)",
)
async def add_member(
    user_id: uuid.UUID, access: CardEditor, user: CurrentUser, db: DbSession
) -> CardOut:
    return await card_service.add_member(db, access, user, user_id)


@router.delete(
    "/{card_id}/members/{user_id}",
    response_model=CardOut,
    summary="Unassign a person from the card (idempotent)",
)
async def remove_member(
    user_id: uuid.UUID, access: CardEditor, user: CurrentUser, db: DbSession
) -> CardOut:
    return await card_service.remove_member(db, access, user, user_id)


@router.post(
    "/{card_id}/checklists",
    response_model=CardChecklists,
    status_code=status.HTTP_201_CREATED,
    summary="Add a checklist; returns every checklist of the card",
)
async def create_checklist(
    payload: ChecklistCreate, access: CardEditor, user: CurrentUser, db: DbSession
) -> CardChecklists:
    return await checklist_service.create_checklist(db, access, user, payload)


@router.get(
    "/{card_id}/comments",
    response_model=CommentPage,
    summary="Comments, newest first (cursor pagination)",
)
async def list_comments(
    access: CardViewer,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=comment_service.MAX_PAGE_SIZE)] = (
        comment_service.DEFAULT_PAGE_SIZE
    ),
    cursor: Annotated[str | None, Query(max_length=200)] = None,
) -> CommentPage:
    return await comment_service.page(db, access.card.id, limit=limit, cursor=cursor)


@router.post(
    "/{card_id}/comments",
    response_model=CommentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a comment; mentioned board members are notified",
)
async def create_comment(
    payload: CommentCreate, access: CardCommenter, user: CurrentUser, db: DbSession
) -> CommentOut:
    return await comment_service.create(db, access, user, payload)


@router.get(
    "/{card_id}/attachments",
    response_model=list[AttachmentOut],
    summary="Attachments, newest first",
)
async def list_attachments(access: CardViewer, db: DbSession) -> list[AttachmentOut]:
    return await attachment_service.list_for_card(db, access.card.id)


@router.post(
    "/{card_id}/attachments",
    response_model=AttachmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a file up to 10 MB (images, PDF, text, office documents, archives)",
    responses={413: {"description": "The file is too large"}, 415: {"description": "Type"}},
)
async def upload_attachment(
    access: CardEditor,
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File(description="The file (multipart field `file`)")],
) -> AttachmentOut:
    return await attachment_service.upload(db, access, user, file)
