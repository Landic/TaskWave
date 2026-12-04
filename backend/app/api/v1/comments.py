from typing import Annotated

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentUser, DbSession, require_comment
from app.schemas.comment import CommentOut, CommentUpdate
from app.services import comments as comment_service
from app.services.authz import BoardAction, CommentAccess

router = APIRouter(prefix="/comments", tags=["comments"])

OwnCommentEditor = Annotated[CommentAccess, require_comment(BoardAction.EDIT_OWN_COMMENT)]


@router.patch("/{comment_id}", response_model=CommentOut, summary="Edit your comment")
async def update_comment(
    payload: CommentUpdate, access: OwnCommentEditor, user: CurrentUser, db: DbSession
) -> CommentOut:
    return await comment_service.update(db, access, user, payload)


@router.delete(
    "/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete your comment (admins and owners: any comment)",
)
async def delete_comment(access: OwnCommentEditor, user: CurrentUser, db: DbSession) -> Response:
    await comment_service.delete(db, access, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
