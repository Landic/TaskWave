from fastapi import APIRouter, Depends

from app.api.deps import CurrentUser, DbSession
from app.core.rate_limit import limit_by_ip
from app.schemas.workspace import InvitationPreview, WorkspaceOut
from app.services import invitations as invitation_service
from app.services import workspaces as workspace_service
from app.services.authz import WorkspaceAction, get_workspace_access

router = APIRouter(prefix="/invitations", tags=["invitations"])


@router.get(
    "/{token}",
    response_model=InvitationPreview,
    summary="Invitation preview (no sign-in required)",
    description="404 for an unknown token, 410 when it expired, was used or revoked.",
    dependencies=[Depends(limit_by_ip("invitation_preview", limit=30, window_seconds=60))],
)
async def preview_invitation(token: str, db: DbSession) -> InvitationPreview:
    return await invitation_service.preview(db, token)


@router.post(
    "/{token}/accept",
    response_model=WorkspaceOut,
    summary="Accept an invitation and join the workspace",
    dependencies=[Depends(limit_by_ip("invitation_accept", limit=30, window_seconds=60))],
)
async def accept_invitation(token: str, user: CurrentUser, db: DbSession) -> WorkspaceOut:
    workspace = await invitation_service.accept(db, token, user)
    access = await get_workspace_access(db, workspace.id, user, WorkspaceAction.VIEW)
    count = await workspace_service.members_count(db, workspace.id)
    return workspace_service.to_out(workspace, access.role, count)
