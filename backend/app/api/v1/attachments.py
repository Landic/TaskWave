import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.deps import CurrentUser, DbSession, OptionalUser, require_attachment
from app.services import attachments as attachment_service
from app.services.authz import AttachmentAccess, BoardAction

router = APIRouter(prefix="/attachments", tags=["attachments"])

AttachmentEditor = Annotated[AttachmentAccess, require_attachment(BoardAction.EDIT_CONTENT)]


@router.get(
    "/{attachment_id}/download",
    summary="Download (a signed link from `url` works without signing in)",
    response_class=Response,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
async def download_attachment(
    attachment_id: uuid.UUID,
    user: OptionalUser,
    db: DbSession,
    expires: Annotated[int | None, Query()] = None,
    sig: Annotated[str | None, Query(max_length=64)] = None,
) -> Response:
    return await attachment_service.download(
        db, attachment_id, user, expires=expires, signature=sig
    )


@router.delete(
    "/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete your attachment (admins and owners: any attachment)",
)
async def delete_attachment(access: AttachmentEditor, user: CurrentUser, db: DbSession) -> Response:
    await attachment_service.delete(db, access, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
