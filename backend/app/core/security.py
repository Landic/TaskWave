"""Passwords (bcrypt), access tokens (JWT) and refresh tokens (random string + SHA-256)."""

import hashlib
import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.core.config import get_settings
from app.core.errors import UnauthorizedError

PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_BYTES = 72  # bcrypt limit
_LETTER_RE = re.compile(r"[^\W\d_]")
_DIGIT_RE = re.compile(r"\d")


def validate_password_policy(password: str) -> str:
    """Minimum complexity: 8+ characters, at least one letter and one digit."""
    if len(password) < PASSWORD_MIN_LENGTH:
        raise ValueError(f"Password must be at least {PASSWORD_MIN_LENGTH} characters long")
    if len(password.encode()) > PASSWORD_MAX_BYTES:
        raise ValueError("Password is too long")
    if not _LETTER_RE.search(password) or not _DIGIT_RE.search(password):
        raise ValueError("Password must contain at least one letter and one digit")
    return password


def hash_password(password: str) -> str:
    return bcrypt.hashpw(
        password.encode(), bcrypt.gensalt(rounds=get_settings().bcrypt_rounds)
    ).decode()


def verify_password(password: str, password_hash: str) -> bool:
    encoded = password.encode()
    if len(encoded) > PASSWORD_MAX_BYTES:
        return False
    return bcrypt.checkpw(encoded, password_hash.encode())


# Compared against when the user is not found, so the response time
# doesn't reveal whether the email exists
DUMMY_PASSWORD_HASH = hash_password(secrets.token_urlsafe(16))


@dataclass(frozen=True)
class AccessTokenPayload:
    user_id: uuid.UUID
    issued_at: datetime


def create_access_token(user_id: uuid.UUID, *, ttl: timedelta | None = None) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    claims = {
        "sub": str(user_id),
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": now
        + (ttl if ttl is not None else timedelta(minutes=settings.access_token_ttl_minutes)),
    }
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> AccessTokenPayload:
    settings = get_settings()
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp", "iat", "type"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedError("Token has expired", code="token_expired") from exc
    except jwt.InvalidTokenError as exc:
        raise UnauthorizedError("Invalid token", code="invalid_token") from exc

    if claims["type"] != "access":
        raise UnauthorizedError("Invalid token", code="invalid_token")
    try:
        user_id = uuid.UUID(claims["sub"])
    except ValueError as exc:
        raise UnauthorizedError("Invalid token", code="invalid_token") from exc
    return AccessTokenPayload(user_id=user_id, issued_at=datetime.fromtimestamp(claims["iat"], UTC))


def generate_secret_token() -> str:
    """256-bit URL-safe random token (refresh tokens, invitation links)."""
    return secrets.token_urlsafe(32)


generate_refresh_token = generate_secret_token


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
