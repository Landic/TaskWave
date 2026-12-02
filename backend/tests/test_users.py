from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import jwt
from httpx import AsyncClient

from app.core.config import get_settings
from tests.factories import DEFAULT_PASSWORD, auth_headers, login, register

ME = "/api/v1/users/me"
PASSWORD = "/api/v1/auth/password"


def _token_issued_at(user_id: str, issued_at: datetime) -> str:
    settings = get_settings()
    claims = {
        "sub": user_id,
        "type": "access",
        "iat": int(issued_at.timestamp()),
        "exp": issued_at + timedelta(minutes=15),
    }
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm)


async def test_me_requires_authentication(client: AsyncClient) -> None:
    response = await client.get(ME)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json()["error"]["code"] == "unauthorized"


async def test_me_rejects_invalid_token(client: AsyncClient) -> None:
    response = await client.get(ME, headers=auth_headers("garbage"))

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_token"


async def test_me_returns_profile(client: AsyncClient) -> None:
    auth = await register(client, email="me@example.com", name="Max")

    response = await client.get(ME, headers=auth_headers(auth["access_token"]))

    assert response.status_code == 200
    assert response.json()["email"] == "me@example.com"
    assert response.json()["name"] == "Max"


async def test_update_profile_name(client: AsyncClient) -> None:
    auth = await register(client)
    headers = auth_headers(auth["access_token"])

    response = await client.patch(ME, json={"name": "  Ira Smirnova "}, headers=headers)

    assert response.status_code == 200
    assert response.json()["name"] == "Ira Smirnova"
    assert (await client.get(ME, headers=headers)).json()["name"] == "Ira Smirnova"


async def test_update_profile_rejects_blank_name(client: AsyncClient) -> None:
    auth = await register(client)

    response = await client.patch(ME, json={"name": ""}, headers=auth_headers(auth["access_token"]))

    assert response.status_code == 422


async def test_change_password_wrong_current(client: AsyncClient) -> None:
    auth = await register(client)

    response = await client.post(
        PASSWORD,
        json={"current_password": "Wrong1234", "new_password": "NewSecret456"},
        headers=auth_headers(auth["access_token"]),
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_password"


async def test_change_password_rejects_weak_new_password(client: AsyncClient) -> None:
    auth = await register(client)

    response = await client.post(
        PASSWORD,
        json={"current_password": DEFAULT_PASSWORD, "new_password": "weak"},
        headers=auth_headers(auth["access_token"]),
    )

    assert response.status_code == 422


async def test_change_password_revokes_other_sessions(
    make_client: Callable[[], AsyncClient],
) -> None:
    current, other = make_client(), make_client()
    auth = await register(current, email="pw@example.com")
    await login(other, "pw@example.com")
    old_token = _token_issued_at(auth["user"]["id"], datetime.now(UTC) - timedelta(minutes=1))

    response = await current.post(
        PASSWORD,
        json={"current_password": DEFAULT_PASSWORD, "new_password": "NewSecret456"},
        headers=auth_headers(auth["access_token"]),
    )

    assert response.status_code == 200
    new_access = response.json()["access_token"]
    # The new access token works; one issued before the change does not
    assert (await current.get(ME, headers=auth_headers(new_access))).status_code == 200
    old = await current.get(ME, headers=auth_headers(old_token))
    assert old.status_code == 401
    assert old.json()["error"]["code"] == "token_revoked"
    # The current session can still refresh; the other one has ended
    assert (await current.post("/api/v1/auth/refresh")).status_code == 200
    assert (await other.post("/api/v1/auth/refresh")).status_code == 401
    # Sign-in works only with the new password
    assert (
        await other.post(
            "/api/v1/auth/login", json={"email": "pw@example.com", "password": DEFAULT_PASSWORD}
        )
    ).status_code == 401
    await login(other, "pw@example.com", "NewSecret456")
