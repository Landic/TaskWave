"""Registration, sign-in, refresh token rotation, sign-out, password change."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AppError, ConflictError, UnauthorizedError
from app.core.rate_limit import RateLimiter, TooManyRequestsError
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models import RefreshToken, User
from app.services import invitations as invitation_service
from app.services import workspaces as workspace_service

LOGIN_MAX_FAILURES = 5
LOGIN_WINDOW_SECONDS = 15 * 60
# When two tabs refresh at the same time, the second one presents an already rotated token.
# Reuse within this window is not treated as theft and does not revoke the session.
REFRESH_REUSE_GRACE = timedelta(seconds=10)


class InvalidCredentialsError(UnauthorizedError):
    code = "invalid_credentials"
    message = "Invalid email or password"


class InvalidRefreshTokenError(UnauthorizedError):
    code = "invalid_refresh_token"
    message = "Session has expired, please sign in again"


@dataclass(frozen=True)
class IssuedTokens:
    access_token: str
    refresh_token: str
    persistent: bool


def _now() -> datetime:
    return datetime.now(UTC)


async def get_user_by_email(db: AsyncSession, email: str) -> User | None:
    result = await db.execute(select(User).where(User.email == email.lower()))
    return result.scalar_one_or_none()


async def _issue_tokens(
    db: AsyncSession,
    user: User,
    *,
    persistent: bool,
    user_agent: str | None,
    family_id: uuid.UUID | None = None,
) -> IssuedTokens:
    settings = get_settings()
    ttl = (
        timedelta(days=settings.refresh_token_ttl_days)
        if persistent
        else timedelta(hours=settings.session_refresh_ttl_hours)
    )
    raw = generate_refresh_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_token(raw),
            family_id=family_id or uuid.uuid4(),
            persistent=persistent,
            expires_at=_now() + ttl,
            user_agent=(user_agent or "")[:255] or None,
        )
    )
    return IssuedTokens(create_access_token(user.id), raw, persistent)


async def register(
    db: AsyncSession,
    *,
    email: str,
    password: str,
    name: str,
    remember_me: bool,
    user_agent: str | None,
) -> tuple[User, IssuedTokens]:
    if await get_user_by_email(db, email) is not None:
        raise ConflictError("A user with this email already exists", code="email_taken")

    user = User(email=email.lower(), name=name, password_hash=hash_password(password))
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as exc:  # concurrent registration with the same email
        await db.rollback()
        raise ConflictError("A user with this email already exists", code="email_taken") from exc

    await workspace_service.create_personal(db, user)
    await invitation_service.accept_pending_for_new_user(db, user)

    tokens = await _issue_tokens(db, user, persistent=remember_me, user_agent=user_agent)
    await db.commit()
    return user, tokens


async def login(
    db: AsyncSession,
    limiter: RateLimiter,
    *,
    email: str,
    password: str,
    remember_me: bool,
    ip: str,
    user_agent: str | None,
) -> tuple[User, IssuedTokens]:
    key = f"login:{email.lower()}:{ip}"
    state = await limiter.peek(key)
    if state.count >= LOGIN_MAX_FAILURES:
        raise TooManyRequestsError(
            state.ttl,
            "Too many failed sign-in attempts. Please try again later",
            code="too_many_attempts",
        )

    user = await get_user_by_email(db, email)
    password_ok = verify_password(password, user.password_hash if user else DUMMY_PASSWORD_HASH)
    if user is None or not password_ok:
        state = await limiter.hit(key, LOGIN_WINDOW_SECONDS)
        raise InvalidCredentialsError(
            details={"attempts_left": max(LOGIN_MAX_FAILURES - state.count, 0)}
        )

    await limiter.reset(key)
    tokens = await _issue_tokens(db, user, persistent=remember_me, user_agent=user_agent)
    await db.commit()
    return user, tokens


async def _get_refresh_record(
    db: AsyncSession, raw_token: str, *, for_update: bool = False
) -> RefreshToken | None:
    query = select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_token))
    if for_update:
        query = query.with_for_update()
    return (await db.execute(query)).scalar_one_or_none()


async def revoke_family(db: AsyncSession, family_id: uuid.UUID, reason: str) -> None:
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=_now(), revoked_reason=reason)
    )


async def revoke_user_tokens(
    db: AsyncSession, user_id: uuid.UUID, reason: str, *, except_family: uuid.UUID | None = None
) -> None:
    query = update(RefreshToken).where(
        RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)
    )
    if except_family is not None:
        query = query.where(RefreshToken.family_id != except_family)
    await db.execute(query.values(revoked_at=_now(), revoked_reason=reason))


async def refresh(
    db: AsyncSession, raw_token: str | None, *, user_agent: str | None
) -> tuple[User, IssuedTokens]:
    if not raw_token:
        raise InvalidRefreshTokenError()
    record = await _get_refresh_record(db, raw_token, for_update=True)
    if record is None:
        raise InvalidRefreshTokenError()

    now = _now()
    if record.revoked_at is not None:
        if record.revoked_reason == "rotated" and now - record.revoked_at < REFRESH_REUSE_GRACE:
            raise UnauthorizedError("Token has already been refreshed", code="refresh_conflict")
        # Reusing a revoked token indicates theft: end the whole session
        await revoke_family(db, record.family_id, "reuse")
        await db.commit()
        raise InvalidRefreshTokenError()
    if record.expires_at <= now:
        raise InvalidRefreshTokenError()

    user = await db.get(User, record.user_id)
    if user is None:
        raise InvalidRefreshTokenError()

    record.revoked_at = now
    record.revoked_reason = "rotated"
    tokens = await _issue_tokens(
        db, user, persistent=record.persistent, user_agent=user_agent, family_id=record.family_id
    )
    await db.commit()
    return user, tokens


async def logout(db: AsyncSession, raw_token: str | None) -> None:
    if not raw_token:
        return
    record = await _get_refresh_record(db, raw_token)
    if record is not None:
        await revoke_family(db, record.family_id, "logout")
        await db.commit()


async def change_password(
    db: AsyncSession,
    user: User,
    *,
    current_password: str,
    new_password: str,
    current_refresh_token: str | None,
) -> str:
    """Changes the password, ends other sessions and returns a new access token."""
    if not verify_password(current_password, user.password_hash):
        raise AppError(
            "Current password is incorrect",
            code="invalid_password",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    keep_family = None
    if current_refresh_token:
        record = await _get_refresh_record(db, current_refresh_token)
        if record is not None and record.user_id == user.id and record.revoked_at is None:
            keep_family = record.family_id

    user.password_hash = hash_password(new_password)
    user.password_changed_at = _now()
    await revoke_user_tokens(db, user.id, "password_change", except_family=keep_family)
    await db.commit()
    return create_access_token(user.id)
