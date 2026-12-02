import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.config import get_settings
from app.core.errors import UnauthorizedError
from app.core.security import (
    create_access_token,
    decode_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    validate_password_policy,
    verify_password,
)


# Non-Latin letters count as letters too
@pytest.mark.parametrize("password", ["Secret123", "пароль123", "a1b2c3d4e5"])
def test_password_policy_accepts_valid(password: str) -> None:
    assert validate_password_policy(password) == password


@pytest.mark.parametrize(
    ("password", "message"),
    [
        ("Ab1", "at least 8"),
        ("onlyletters", "one letter and one digit"),
        ("12345678", "one letter and one digit"),
        ("я" * 40 + "1", "too long"),  # 81 bytes in UTF-8
    ],
)
def test_password_policy_rejects_invalid(password: str, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        validate_password_policy(password)


def test_hash_and_verify_password() -> None:
    hashed = hash_password("Secret123")

    assert hashed != "Secret123"
    assert verify_password("Secret123", hashed)
    assert not verify_password("Secret124", hashed)
    assert not verify_password("x" * 100, hashed)


def test_access_token_roundtrip() -> None:
    user_id = uuid.uuid4()

    payload = decode_access_token(create_access_token(user_id))

    assert payload.user_id == user_id
    assert abs((datetime.now(UTC) - payload.issued_at).total_seconds()) < 5


def test_expired_access_token_rejected() -> None:
    token = create_access_token(uuid.uuid4(), ttl=timedelta(seconds=-1))

    with pytest.raises(UnauthorizedError) as exc:
        decode_access_token(token)
    assert exc.value.code == "token_expired"


def _encode(claims: dict[str, object], secret: str | None = None) -> str:
    settings = get_settings()
    return jwt.encode(claims, secret or settings.jwt_secret, algorithm=settings.jwt_algorithm)


@pytest.mark.parametrize(
    "token",
    [
        "not-a-jwt",
        _encode(
            {"sub": str(uuid.uuid4()), "type": "access", "iat": 1, "exp": 4102444800},
            secret="another-secret-of-sufficient-length!!",
        ),
        _encode({"sub": str(uuid.uuid4()), "type": "refresh", "iat": 1, "exp": 4102444800}),
        _encode({"sub": "not-uuid", "type": "access", "iat": 1, "exp": 4102444800}),
        _encode({"sub": str(uuid.uuid4()), "type": "access", "exp": 4102444800}),
    ],
    ids=["garbage", "wrong-signature", "wrong-type", "bad-sub", "no-iat"],
)
def test_invalid_access_tokens_rejected(token: str) -> None:
    with pytest.raises(UnauthorizedError) as exc:
        decode_access_token(token)
    assert exc.value.code == "invalid_token"


def test_refresh_token_generation_and_hash() -> None:
    first, second = generate_refresh_token(), generate_refresh_token()

    assert first != second
    assert len(first) >= 40
    assert hash_token(first) == hash_token(first)
    assert len(hash_token(first)) == 64
