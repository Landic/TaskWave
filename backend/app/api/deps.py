from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.errors import UnauthorizedError
from app.core.security import decode_access_token
from app.models import User

_bearer = HTTPBearer(auto_error=False, description="Access token from /auth/login")

DbSession = Annotated[AsyncSession, Depends(get_db)]


async def get_current_user(
    db: DbSession,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> User:
    if credentials is None:
        raise UnauthorizedError(headers={"WWW-Authenticate": "Bearer"})

    payload = decode_access_token(credentials.credentials)
    user = await db.get(User, payload.user_id)
    if user is None:
        raise UnauthorizedError("User not found", code="invalid_token")
    # Tokens issued before the last password change are invalid (iat has 1-second precision)
    if payload.issued_at < user.password_changed_at.replace(microsecond=0):
        raise UnauthorizedError("Session has ended, please sign in again", code="token_revoked")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
