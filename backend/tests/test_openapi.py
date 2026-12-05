"""Swagger stays complete: every route is tagged and described, errors are documented."""

from typing import Any

from app.main import create_app

HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def _schema() -> dict[str, Any]:
    return create_app().openapi()


def _operations(schema: dict[str, Any]) -> list[tuple[str, str, dict[str, Any]]]:
    return [
        (method.upper(), path, operation)
        for path, operations in schema["paths"].items()
        for method, operation in operations.items()
        if method in HTTP_METHODS
    ]


def test_every_tag_used_is_described() -> None:
    schema = _schema()
    described = {tag["name"] for tag in schema["tags"] if tag.get("description")}
    used = {tag for _, _, operation in _operations(schema) for tag in operation.get("tags", [])}
    assert used <= described


def test_every_operation_has_a_tag_and_a_summary() -> None:
    for method, path, operation in _operations(_schema()):
        assert operation.get("tags"), f"{method} {path} has no tag"
        assert operation.get("summary"), f"{method} {path} has no summary"


def test_protected_operations_document_their_errors() -> None:
    for method, path, operation in _operations(_schema()):
        responses = operation["responses"]
        if operation.get("security"):
            assert "401" in responses, f"{method} {path}"
        if "{" in path:
            assert {"403", "404"} <= set(responses), f"{method} {path}"
    login = _schema()["paths"]["/api/v1/auth/login"]["post"]
    assert "429" in login["responses"]


def test_key_requests_have_examples() -> None:
    schemas = _schema()["components"]["schemas"]
    for name in ("RegisterRequest", "LoginRequest", "BoardCreate", "CardCreate", "CardMove"):
        assert schemas[name].get("examples"), name
