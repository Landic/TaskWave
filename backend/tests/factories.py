"""Test data factories and helpers for API tests."""

import itertools
from typing import Any

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.models import User

DEFAULT_PASSWORD = "Secret123"
_counter = itertools.count(1)


async def create_user(
    db: AsyncSession,
    *,
    email: str | None = None,
    name: str = "Test User",
    password: str = DEFAULT_PASSWORD,
) -> User:
    user = User(
        email=(email or f"user{next(_counter)}@example.com").lower(),
        name=name,
        password_hash=hash_password(password),
    )
    db.add(user)
    await db.flush()
    return user


async def register(client: AsyncClient, **overrides: Any) -> dict[str, Any]:
    payload = {
        "email": f"user{next(_counter)}@example.com",
        "password": DEFAULT_PASSWORD,
        "name": "Anna",
        **overrides,
    }
    response = await client.post("/api/v1/auth/register", json=payload)
    assert response.status_code == 201, response.text
    return dict(response.json())


async def login(
    client: AsyncClient, email: str, password: str = DEFAULT_PASSWORD, **extra: Any
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": password, **extra}
    )
    assert response.status_code == 200, response.text
    return dict(response.json())


def auth_headers(access_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {access_token}"}
