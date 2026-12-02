from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_token
from app.models import RefreshToken
from tests.factories import DEFAULT_PASSWORD, auth_headers, create_user, login, register

AUTH = "/api/v1/auth"
COOKIE = "tw_refresh"


def _set_cookie_header(client_response: object) -> str:
    return str(client_response.headers.get("set-cookie", ""))  # type: ignore[attr-defined]


# --- Registration ---------------------------------------------------------------------------


async def test_register_creates_user_and_sets_refresh_cookie(client: AsyncClient) -> None:
    response = await client.post(
        f"{AUTH}/register",
        json={"email": "Anna@Example.com", "password": DEFAULT_PASSWORD, "name": "  Anna  "},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 15 * 60
    assert body["user"]["email"] == "anna@example.com"
    assert body["user"]["name"] == "Anna"
    assert "password_hash" not in body["user"]

    cookie = _set_cookie_header(response).lower()
    assert f"{COOKIE}=" in cookie
    assert "httponly" in cookie
    assert "samesite=strict" in cookie
    assert "path=/api/v1/auth" in cookie
    assert "max-age=" in cookie  # remember_me is the default for registration
    assert response.headers["cache-control"] == "no-store"


async def test_register_duplicate_email_case_insensitive(client: AsyncClient) -> None:
    await register(client, email="dup@example.com")

    response = await client.post(
        f"{AUTH}/register",
        json={"email": "DUP@example.com", "password": DEFAULT_PASSWORD, "name": "Ira"},
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "email_taken"


@pytest.mark.parametrize(
    "payload",
    [
        {"email": "not-an-email", "password": DEFAULT_PASSWORD, "name": "Anna"},
        {"email": "a@example.com", "password": "short1", "name": "Anna"},
        {"email": "a@example.com", "password": "onlyletters", "name": "Anna"},
        {"email": "a@example.com", "password": DEFAULT_PASSWORD, "name": "   "},
        {"email": "a@example.com", "password": DEFAULT_PASSWORD},
    ],
    ids=["bad-email", "short-password", "weak-password", "blank-name", "no-name"],
)
async def test_register_validation(client: AsyncClient, payload: dict[str, str]) -> None:
    response = await client.post(f"{AUTH}/register", json=payload)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


# --- Sign-in and attempt limiting -----------------------------------------------------------


async def test_login_success(client: AsyncClient, db: AsyncSession) -> None:
    await create_user(db, email="max@example.com")

    body = await login(client, "MAX@example.com")

    assert body["user"]["email"] == "max@example.com"
    me = await client.get("/api/v1/users/me", headers=auth_headers(body["access_token"]))
    assert me.status_code == 200


async def test_login_without_remember_me_sets_session_cookie(
    client: AsyncClient, db: AsyncSession
) -> None:
    await create_user(db, email="s@example.com")

    response = await client.post(
        f"{AUTH}/login", json={"email": "s@example.com", "password": DEFAULT_PASSWORD}
    )

    cookie = _set_cookie_header(response).lower()
    assert f"{COOKIE}=" in cookie
    assert "max-age" not in cookie
    assert "expires" not in cookie


async def test_login_with_remember_me_sets_persistent_cookie(
    client: AsyncClient, db: AsyncSession
) -> None:
    await create_user(db, email="r@example.com")

    response = await client.post(
        f"{AUTH}/login",
        json={"email": "r@example.com", "password": DEFAULT_PASSWORD, "remember_me": True},
    )

    assert f"max-age={30 * 86400}" in _set_cookie_header(response).lower()


async def test_login_errors_do_not_reveal_email_existence(
    client: AsyncClient, db: AsyncSession
) -> None:
    await create_user(db, email="known@example.com")

    wrong_password = await client.post(
        f"{AUTH}/login", json={"email": "known@example.com", "password": "Wrong1234"}
    )
    unknown_email = await client.post(
        f"{AUTH}/login", json={"email": "unknown@example.com", "password": "Wrong1234"}
    )

    for response in (wrong_password, unknown_email):
        assert response.status_code == 401
        error = response.json()["error"]
        assert error["code"] == "invalid_credentials"
        assert error["message"] == "Invalid email or password"
        assert error["details"] == {"attempts_left": 4}


async def test_login_blocked_after_five_failures(client: AsyncClient, db: AsyncSession) -> None:
    await create_user(db, email="brute@example.com")
    bad = {"email": "brute@example.com", "password": "Wrong1234"}

    attempts_left = []
    for _ in range(5):
        response = await client.post(f"{AUTH}/login", json=bad)
        assert response.status_code == 401
        attempts_left.append(response.json()["error"]["details"]["attempts_left"])

    blocked = await client.post(
        f"{AUTH}/login", json={"email": "brute@example.com", "password": DEFAULT_PASSWORD}
    )

    assert attempts_left == [4, 3, 2, 1, 0]
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "too_many_attempts"
    assert 0 < int(blocked.headers["retry-after"]) <= 15 * 60


async def test_successful_login_resets_failure_counter(
    client: AsyncClient, db: AsyncSession
) -> None:
    await create_user(db, email="reset@example.com")
    bad = {"email": "reset@example.com", "password": "Wrong1234"}

    for _ in range(4):
        await client.post(f"{AUTH}/login", json=bad)
    await login(client, "reset@example.com")
    response = await client.post(f"{AUTH}/login", json=bad)

    assert response.json()["error"]["details"]["attempts_left"] == 4


# --- Refresh with rotation ------------------------------------------------------------------


async def test_refresh_rotates_token(client: AsyncClient) -> None:
    await register(client)
    old_cookie = client.cookies[COOKIE]

    response = await client.post(f"{AUTH}/refresh")

    assert response.status_code == 200
    assert response.json()["access_token"]
    assert client.cookies[COOKIE] != old_cookie


async def test_refresh_without_cookie(client: AsyncClient) -> None:
    response = await client.post(f"{AUTH}/refresh")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_refresh_token"


async def test_refresh_with_unknown_token(client: AsyncClient) -> None:
    client.cookies.set(COOKIE, "unknown-token", path="/api/v1/auth")

    response = await client.post(f"{AUTH}/refresh")

    assert response.status_code == 401


async def test_refresh_reuse_within_grace_period_keeps_session(
    make_client: Callable[[], AsyncClient],
) -> None:
    tab_a, tab_b = make_client(), make_client()
    await register(tab_a)
    old = tab_a.cookies[COOKIE]
    tab_b.cookies.set(COOKIE, old, path="/api/v1/auth")

    first = await tab_a.post(f"{AUTH}/refresh")
    second = await tab_b.post(f"{AUTH}/refresh")  # two tabs racing

    assert first.status_code == 200
    assert second.status_code == 401
    assert second.json()["error"]["code"] == "refresh_conflict"
    assert (await tab_a.post(f"{AUTH}/refresh")).status_code == 200


async def test_refresh_reuse_after_grace_revokes_family(
    make_client: Callable[[], AsyncClient], db: AsyncSession
) -> None:
    victim, attacker = make_client(), make_client()
    await register(victim)
    stolen = victim.cookies[COOKIE]
    attacker.cookies.set(COOKIE, stolen, path="/api/v1/auth")
    assert (await victim.post(f"{AUTH}/refresh")).status_code == 200
    # Move the rotation moment outside the race window
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.token_hash == hash_token(stolen))
        .values(revoked_at=datetime.now(UTC) - timedelta(minutes=1))
    )

    reuse = await attacker.post(f"{AUTH}/refresh")
    victim_refresh = await victim.post(f"{AUTH}/refresh")

    assert reuse.status_code == 401
    assert victim_refresh.status_code == 401  # the whole family is revoked
    tokens = (await db.execute(select(RefreshToken))).scalars().all()
    assert all(t.revoked_at is not None for t in tokens)
    assert any(t.revoked_reason == "reuse" for t in tokens)


async def test_refresh_expired_token(client: AsyncClient, db: AsyncSession) -> None:
    await register(client)
    await db.execute(
        update(RefreshToken).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )

    response = await client.post(f"{AUTH}/refresh")

    assert response.status_code == 401


async def test_refresh_rejects_foreign_origin(client: AsyncClient) -> None:
    await register(client)

    response = await client.post(f"{AUTH}/refresh", headers={"Origin": "https://evil.example"})

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "invalid_origin"


async def test_refresh_accepts_allowed_origin(client: AsyncClient) -> None:
    await register(client)

    response = await client.post(f"{AUTH}/refresh", headers={"Origin": "http://localhost:5173"})

    assert response.status_code == 200


# --- Sign-out --------------------------------------------------------------------------------


async def test_logout_revokes_session_and_clears_cookie(client: AsyncClient) -> None:
    await register(client)
    token = client.cookies[COOKIE]

    response = await client.post(f"{AUTH}/logout")

    assert response.status_code == 204
    assert COOKIE not in client.cookies
    client.cookies.set(COOKIE, token, path="/api/v1/auth")
    assert (await client.post(f"{AUTH}/refresh")).status_code == 401


async def test_logout_without_cookie_is_noop(client: AsyncClient) -> None:
    response = await client.post(f"{AUTH}/logout")

    assert response.status_code == 204
