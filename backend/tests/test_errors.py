import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.core.errors import ConflictError, NotFoundError, register_error_handlers


class Payload(BaseModel):
    title: str


def _make_app() -> FastAPI:
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/missing")
    async def missing() -> None:
        raise NotFoundError("Карточка не найдена", code="card_not_found")

    @app.get("/conflict")
    async def conflict() -> None:
        raise ConflictError(details={"field": "email"})

    @app.post("/validate")
    async def validate(payload: Payload) -> Payload:
        return payload

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("unexpected")

    return app


@pytest.fixture
async def error_client() -> AsyncClient:
    transport = ASGITransport(app=_make_app(), raise_app_exceptions=False)
    return AsyncClient(transport=transport, base_url="http://test")


async def test_app_error_format(error_client: AsyncClient) -> None:
    response = await error_client.get("/missing")

    assert response.status_code == 404
    assert response.json() == {
        "error": {"code": "card_not_found", "message": "Карточка не найдена", "details": None}
    }


async def test_app_error_defaults_and_details(error_client: AsyncClient) -> None:
    response = await error_client.get("/conflict")

    assert response.status_code == 409
    assert response.json()["error"] == {
        "code": "conflict",
        "message": "Конфликт данных",
        "details": {"field": "email"},
    }


async def test_validation_error_format(error_client: AsyncClient) -> None:
    response = await error_client.post("/validate", json={})

    assert response.status_code == 422
    body = response.json()["error"]
    assert body["code"] == "validation_error"
    assert body["details"][0]["loc"] == ["body", "title"]


async def test_unknown_route_format(error_client: AsyncClient) -> None:
    response = await error_client.get("/nope")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


async def test_unhandled_error_hides_details(error_client: AsyncClient) -> None:
    response = await error_client.get("/boom")

    assert response.status_code == 500
    assert response.json()["error"] == {
        "code": "internal_error",
        "message": "Внутренняя ошибка сервера",
        "details": None,
    }
