"""What Swagger shows besides the routes: the overview, tag descriptions and error responses."""

from typing import Any

from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi
from pydantic import BaseModel, Field

DESCRIPTION = """
REST API of the TaskWave kanban board. The protocol is described in detail in `docs/API.md`.

**Authentication.** `POST /api/v1/auth/login` (or `/register`) returns a short-lived access token
(15 minutes) and sets an httpOnly refresh cookie (path `/api/v1/auth`, SameSite=Strict).
Send the access token as `Authorization: Bearer <token>`; get a new one with
`POST /api/v1/auth/refresh`, which also rotates the cookie. Press **Authorize** above to try
the protected routes here.

**Errors** always have one shape: `{"error": {"code": "...", "message": "...", "details": ...}}`.
`code` is stable and meant for programs; `message` is for people.
An object you may not see answers **404**, the same as one that does not exist; an object you
see but may not change answers **403**.

**Ordering.** Lists, cards and checklist items are placed with `before_id` / `after_id`
(the neighbours after the change), never with raw positions.

**Realtime.** `WS /ws/boards/{board_id}` streams board events and presence, `WS /ws/me`
streams notifications. The first message must be `{"type": "auth", "token": "<access token>"}`;
see `docs/API.md` for the event list and close codes.

**Echo filtering.** Send any unique `X-Client-Mutation-Id` with a change: the resulting
WebSocket event carries it as `client_mutation_id`, so the tab that made the change can skip it.
"""

TAGS: list[dict[str, str]] = [
    {"name": "system", "description": "Health of the API, the database and Redis."},
    {
        "name": "auth",
        "description": "Registration, sign-in, token refresh with rotation, sign-out and password "
        "change. Sign-in and registration are rate limited per IP and email.",
    },
    {"name": "users", "description": "The signed-in user's profile and avatar."},
    {
        "name": "workspaces",
        "description": "Team spaces: members with roles (owner, admin, member, viewer), "
        "invitations by email or link, and the boards of a workspace.",
    },
    {
        "name": "boards",
        "description": "A board with its lists and card previews in one call, settings, "
        "favorites, archive, activity, presence, board members and labels.",
    },
    {"name": "lists", "description": "Columns of a board and new cards in them."},
    {
        "name": "cards",
        "description": "A card in full; moving between lists; labels, assignees, checklists, "
        "comments and attachments of a card.",
    },
    {"name": "labels", "description": "Changing and deleting labels of a board."},
    {"name": "checklists", "description": "Checklists of a card and their items."},
    {"name": "comments", "description": "Editing and deleting comments (authors and admins)."},
    {
        "name": "attachments",
        "description": "Downloading (by a signed link or with access to the board) and deleting "
        "files attached to cards.",
    },
    {"name": "invitations", "description": "Previewing and accepting a workspace invitation."},
    {"name": "notifications", "description": "Assignments, mentions, invitations and reminders."},
    {"name": "search", "description": "Card search over every board the user can see."},
]


class ErrorDetail(BaseModel):
    code: str = Field(examples=["board_not_found"])
    message: str = Field(examples=["Board not found"])
    details: Any = Field(default=None, description="Field errors for 422, otherwise usually null")


class ErrorResponse(BaseModel):
    error: ErrorDetail


_ERRORS = {
    "401": "Not signed in, or the access token expired (refresh it and retry)",
    "403": "Signed in, but your role does not allow this",
    "404": "The object does not exist or you may not see it",
    "429": "Too many attempts; `Retry-After` says when to try again",
}
_RATE_LIMITED = {"/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/password"}


def _error_response(description: str) -> dict[str, Any]:
    return {
        "description": description,
        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/ErrorResponse"}}},
    }


def _add_error_responses(schema: dict[str, Any]) -> None:
    schema["components"]["schemas"]["ErrorDetail"] = ErrorDetail.model_json_schema()
    schema["components"]["schemas"]["ErrorResponse"] = {
        "type": "object",
        "title": "ErrorResponse",
        "required": ["error"],
        "properties": {"error": {"$ref": "#/components/schemas/ErrorDetail"}},
    }
    for path, operations in schema["paths"].items():
        for operation in operations.values():
            responses = operation.setdefault("responses", {})
            codes = []
            if operation.get("security"):
                codes.append("401")
            if "{" in path:
                codes += ["403", "404"]
            if path in _RATE_LIMITED:
                codes.append("429")
            for code in codes:
                responses.setdefault(code, _error_response(_ERRORS[code]))


def install_openapi(app: FastAPI) -> None:
    """Builds the schema once, with the shared error responses added to every operation."""

    def openapi() -> dict[str, Any]:
        if app.openapi_schema is None:
            schema = get_openapi(
                title=app.title,
                version=app.version,
                description=app.description,
                routes=app.routes,
                tags=TAGS,
            )
            _add_error_responses(schema)
            app.openapi_schema = schema
        return app.openapi_schema

    app.openapi = openapi  # type: ignore[method-assign]
