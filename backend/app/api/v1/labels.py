from typing import Annotated

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentUser, DbSession, require_label
from app.schemas.label import LabelOut, LabelUpdate
from app.services import labels as label_service
from app.services.authz import BoardAction, LabelAccess

router = APIRouter(prefix="/labels", tags=["labels"])

LabelEditor = Annotated[LabelAccess, require_label(BoardAction.EDIT_CONTENT)]


@router.patch("/{label_id}", response_model=LabelOut, summary="Rename or recolor a label")
async def update_label(
    payload: LabelUpdate, access: LabelEditor, user: CurrentUser, db: DbSession
) -> LabelOut:
    return await label_service.update(db, access, user, payload)


@router.delete(
    "/{label_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a label (it is removed from every card)",
)
async def delete_label(access: LabelEditor, user: CurrentUser, db: DbSession) -> Response:
    await label_service.delete(db, access, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
