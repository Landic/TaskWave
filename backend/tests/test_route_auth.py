"""Every API route requires authentication except an explicit whitelist (ARCHITECTURE.md §6)."""

import re
import uuid

import pytest
from fastapi import FastAPI
from httpx import AsyncClient

from app.main import create_app

# (method, path) that work without a token
PUBLIC_ROUTES = {
    ("GET", "/health"),
    ("POST", "/api/v1/auth/register"),
    ("POST", "/api/v1/auth/login"),
    ("POST", "/api/v1/auth/refresh"),
    ("POST", "/api/v1/auth/logout"),
    ("GET", "/api/v1/invitations/{token}"),
    # Public boards are readable anonymously; private ones answer 404
    ("GET", "/api/v1/boards/{board_id}"),
    ("GET", "/api/v1/boards/{board_id}/activity"),
    ("GET", "/api/v1/boards/{board_id}/labels"),
    ("GET", "/api/v1/boards/{board_id}/presence"),
    ("GET", "/api/v1/cards/{card_id}"),
    ("GET", "/api/v1/cards/{card_id}/activity"),
    ("GET", "/api/v1/cards/{card_id}/comments"),
    ("GET", "/api/v1/cards/{card_id}/attachments"),
    # A signed link or access to the board
    ("GET", "/api/v1/attachments/{attachment_id}/download"),
    # Unguessable file names
    ("GET", "/api/v1/avatars/{user_id}/{filename}"),
}


HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def _api_routes(app: FastAPI) -> list[tuple[str, str]]:
    # The OpenAPI schema lists every route, including those of lazily included routers
    paths: dict[str, dict[str, object]] = app.openapi()["paths"]
    return sorted(
        (method.upper(), path)
        for path, operations in paths.items()
        for method in operations
        if method in HTTP_METHODS
    )


PROTECTED = [r for r in _api_routes(create_app()) if r not in PUBLIC_ROUTES]
assert len(PROTECTED) > 20, "route discovery found too few routes"


def _fill(path: str) -> str:
    return re.sub(r"\{[^}]+\}", lambda _: str(uuid.uuid4()), path)


def test_whitelist_matches_existing_routes() -> None:
    assert set(_api_routes(create_app())) >= PUBLIC_ROUTES


@pytest.mark.parametrize(("method", "path"), PROTECTED, ids=[f"{m} {p}" for m, p in PROTECTED])
async def test_route_requires_authentication(client: AsyncClient, method: str, path: str) -> None:
    response = await client.request(method, _fill(path), json={})

    assert response.status_code == 401, f"{method} {path} answered {response.status_code}"
