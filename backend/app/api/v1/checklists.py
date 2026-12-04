from typing import Annotated

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentUser, DbSession, require_checklist, require_checklist_item
from app.schemas.checklist import (
    CardChecklists,
    ChecklistItemCreate,
    ChecklistItemUpdate,
    ChecklistUpdate,
)
from app.services import checklists as checklist_service
from app.services.authz import BoardAction, ChecklistAccess, ChecklistItemAccess

router = APIRouter(tags=["checklists"])

ChecklistEditor = Annotated[ChecklistAccess, require_checklist(BoardAction.EDIT_CONTENT)]
ItemEditor = Annotated[ChecklistItemAccess, require_checklist_item(BoardAction.EDIT_CONTENT)]


@router.patch(
    "/checklists/{checklist_id}",
    response_model=CardChecklists,
    summary="Rename or reorder a checklist; returns every checklist of the card",
)
async def update_checklist(
    payload: ChecklistUpdate, access: ChecklistEditor, user: CurrentUser, db: DbSession
) -> CardChecklists:
    return await checklist_service.update_checklist(db, access, user, payload)


@router.delete(
    "/checklists/{checklist_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a checklist with its items",
)
async def delete_checklist(access: ChecklistEditor, user: CurrentUser, db: DbSession) -> Response:
    await checklist_service.delete_checklist(db, access, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/checklists/{checklist_id}/items",
    response_model=CardChecklists,
    status_code=status.HTTP_201_CREATED,
    summary="Add an item (at the end unless before_id / after_id is given)",
)
async def create_item(
    payload: ChecklistItemCreate, access: ChecklistEditor, user: CurrentUser, db: DbSession
) -> CardChecklists:
    return await checklist_service.create_item(db, access, user, payload)


@router.patch(
    "/checklist-items/{item_id}",
    response_model=CardChecklists,
    summary="Edit, check/uncheck or move an item (also to another checklist of the card)",
)
async def update_item(
    payload: ChecklistItemUpdate, access: ItemEditor, user: CurrentUser, db: DbSession
) -> CardChecklists:
    return await checklist_service.update_item(db, access, user, payload)


@router.delete(
    "/checklist-items/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an item",
)
async def delete_item(access: ItemEditor, user: CurrentUser, db: DbSession) -> Response:
    await checklist_service.delete_item(db, access, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
