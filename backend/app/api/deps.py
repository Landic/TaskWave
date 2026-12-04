import uuid
from typing import Annotated, Any

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.errors import UnauthorizedError
from app.core.events import current_actor_var
from app.core.security import decode_access_token
from app.models import User
from app.services import authz
from app.services.authz import (
    AttachmentAccess,
    BoardAccess,
    BoardAction,
    CardAccess,
    ChecklistAccess,
    ChecklistItemAccess,
    CommentAccess,
    LabelAccess,
    ListAccess,
    WorkspaceAccess,
    WorkspaceAction,
)

_bearer = HTTPBearer(auto_error=False, description="Access token from /auth/login")

DbSession = Annotated[AsyncSession, Depends(get_db)]
BearerCredentials = Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]


async def user_from_token(db: AsyncSession, token: str) -> User:
    payload = decode_access_token(token)
    user = await db.get(User, payload.user_id)
    if user is None:
        raise UnauthorizedError("User not found", code="invalid_token")
    # Tokens issued before the last password change are invalid (iat has 1-second precision)
    if payload.issued_at < user.password_changed_at.replace(microsecond=0):
        raise UnauthorizedError("Session has ended, please sign in again", code="token_revoked")
    current_actor_var.set((user.id, user.name))
    return user


async def get_current_user(db: DbSession, credentials: BearerCredentials) -> User:
    if credentials is None:
        raise UnauthorizedError(headers={"WWW-Authenticate": "Bearer"})
    return await user_from_token(db, credentials.credentials)


async def get_optional_user(db: DbSession, credentials: BearerCredentials) -> User | None:
    """For endpoints that also serve signed-out visitors (public boards).

    A present but invalid token is still rejected with 401.
    """
    if credentials is None:
        return None
    return await user_from_token(db, credentials.credentials)


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalUser = Annotated[User | None, Depends(get_optional_user)]


def require_workspace(action: WorkspaceAction) -> Any:
    """Dependency: the workspace from the `workspace_id` path parameter if the action is allowed."""

    async def dependency(
        workspace_id: uuid.UUID, user: CurrentUser, db: DbSession
    ) -> WorkspaceAccess:
        return await authz.get_workspace_access(db, workspace_id, user, action)

    return Depends(dependency)


def require_board(action: BoardAction, *, allow_anonymous: bool = False) -> Any:
    """Dependency: the board from the `board_id` path parameter, if the action is allowed."""
    if allow_anonymous:

        async def public_dependency(
            board_id: uuid.UUID, user: OptionalUser, db: DbSession
        ) -> BoardAccess:
            return await authz.get_board_access(db, board_id, user, action)

        return Depends(public_dependency)

    async def dependency(board_id: uuid.UUID, user: CurrentUser, db: DbSession) -> BoardAccess:
        return await authz.get_board_access(db, board_id, user, action)

    return Depends(dependency)


def require_list(action: BoardAction) -> Any:
    """Dependency: the list from the `list_id` path parameter, if the action is allowed."""

    async def dependency(list_id: uuid.UUID, user: CurrentUser, db: DbSession) -> ListAccess:
        return await authz.get_list_access(db, list_id, user, action)

    return Depends(dependency)


def require_card(action: BoardAction, *, allow_anonymous: bool = False) -> Any:
    """Dependency: the card from the `card_id` path parameter, if the action is allowed."""
    if allow_anonymous:

        async def public_dependency(
            card_id: uuid.UUID, user: OptionalUser, db: DbSession
        ) -> CardAccess:
            return await authz.get_card_access(db, card_id, user, action)

        return Depends(public_dependency)

    async def dependency(card_id: uuid.UUID, user: CurrentUser, db: DbSession) -> CardAccess:
        return await authz.get_card_access(db, card_id, user, action)

    return Depends(dependency)


def require_label(action: BoardAction) -> Any:
    """Dependency: the label from the `label_id` path parameter, if the action is allowed."""

    async def dependency(label_id: uuid.UUID, user: CurrentUser, db: DbSession) -> LabelAccess:
        return await authz.get_label_access(db, label_id, user, action)

    return Depends(dependency)


def require_checklist(action: BoardAction) -> Any:
    """Dependency: the checklist from the `checklist_id` path parameter."""

    async def dependency(
        checklist_id: uuid.UUID, user: CurrentUser, db: DbSession
    ) -> ChecklistAccess:
        return await authz.get_checklist_access(db, checklist_id, user, action)

    return Depends(dependency)


def require_checklist_item(action: BoardAction) -> Any:
    """Dependency: the checklist item from the `item_id` path parameter."""

    async def dependency(
        item_id: uuid.UUID, user: CurrentUser, db: DbSession
    ) -> ChecklistItemAccess:
        return await authz.get_checklist_item_access(db, item_id, user, action)

    return Depends(dependency)


def require_comment(action: BoardAction) -> Any:
    """Dependency: the comment from the `comment_id` path parameter."""

    async def dependency(comment_id: uuid.UUID, user: CurrentUser, db: DbSession) -> CommentAccess:
        return await authz.get_comment_access(db, comment_id, user, action)

    return Depends(dependency)


def require_attachment(action: BoardAction) -> Any:
    """Dependency: the attachment from the `attachment_id` path parameter."""

    async def dependency(
        attachment_id: uuid.UUID, user: CurrentUser, db: DbSession
    ) -> AttachmentAccess:
        return await authz.get_attachment_access(db, attachment_id, user, action)

    return Depends(dependency)
