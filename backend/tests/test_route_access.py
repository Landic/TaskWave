"""A signed-in stranger gets nothing of another team (ARCHITECTURE.md §6).

Every route that names an object (`/boards/{board_id}`, `/comments/{comment_id}`, …) is called by
a user outside the workspace with the ids of real objects and a valid body, so the answer can only
be decided by the access check: it must be 403 or 404, never data and never a change.
Routes without an object id act on the caller's own data; `test_route_auth.py` covers them.
"""

import re
import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import create_app
from app.models import Card, Comment, Notification
from tests.factories import build_team, create_board, create_card, create_label, create_list

HTTP_METHODS = {"get", "post", "put", "patch", "delete"}

# Ids that do not name an object of the team: covered elsewhere
SKIPPED_PARAMS = {
    "token",  # an invitation link is the access itself
    "filename",  # avatars are public under unguessable names
}

# Valid bodies, so validation (422) cannot answer before the access check
BODIES: dict[tuple[str, str], dict[str, Any]] = {
    ("PATCH", "/api/v1/workspaces/{workspace_id}"): {"name": "Taken over"},
    ("POST", "/api/v1/workspaces/{workspace_id}/members"): {"email": "spy@example.com"},
    ("PATCH", "/api/v1/workspaces/{workspace_id}/members/{user_id}"): {"role": "admin"},
    ("POST", "/api/v1/workspaces/{workspace_id}/invitations"): {"role": "member"},
    ("POST", "/api/v1/workspaces/{workspace_id}/boards"): {"title": "Planted"},
    ("PATCH", "/api/v1/boards/{board_id}"): {"title": "Taken over"},
    ("POST", "/api/v1/boards/{board_id}/lists"): {"title": "Planted"},
    ("POST", "/api/v1/boards/{board_id}/members"): {"email": "spy@example.com"},
    ("PATCH", "/api/v1/boards/{board_id}/members/{user_id}"): {"role": "admin"},
    ("POST", "/api/v1/boards/{board_id}/labels"): {"color": "red", "name": "Planted"},
    ("PATCH", "/api/v1/lists/{list_id}"): {"title": "Taken over"},
    ("POST", "/api/v1/lists/{list_id}/cards"): {"title": "Planted"},
    ("PATCH", "/api/v1/cards/{card_id}"): {"title": "Taken over"},
    ("POST", "/api/v1/cards/{card_id}/move"): {"list_id": "{list_id}"},
    ("POST", "/api/v1/cards/{card_id}/checklists"): {"title": "Planted"},
    ("POST", "/api/v1/cards/{card_id}/comments"): {"text": "Planted"},
    ("PATCH", "/api/v1/labels/{label_id}"): {"name": "Taken over"},
    ("PATCH", "/api/v1/checklists/{checklist_id}"): {"title": "Taken over"},
    ("POST", "/api/v1/checklists/{checklist_id}/items"): {"text": "Planted"},
    ("PATCH", "/api/v1/checklist-items/{item_id}"): {"is_done": True},
    ("PATCH", "/api/v1/comments/{comment_id}"): {"text": "Taken over"},
}
UPLOADS = {("POST", "/api/v1/cards/{card_id}/attachments")}


def _operations(app: FastAPI) -> dict[tuple[str, str], dict[str, Any]]:
    paths: dict[str, dict[str, dict[str, Any]]] = app.openapi()["paths"]
    return {
        (method.upper(), path): operation
        for path, operations in paths.items()
        for method, operation in operations.items()
        if method in HTTP_METHODS
    }


def _params(path: str) -> set[str]:
    return set(re.findall(r"\{([^}]+)\}", path))


OPERATIONS = _operations(create_app())
SCOPED = sorted(
    route for route in OPERATIONS if _params(route[1]) and not _params(route[1]) & SKIPPED_PARAMS
)
assert len(SCOPED) > 40, "route discovery found too few routes"


def test_every_route_with_a_body_has_one_here() -> None:
    with_body = {route for route in SCOPED if "requestBody" in OPERATIONS[route]}
    assert with_body == set(BODIES) | UPLOADS


async def _team_objects(db: AsyncSession, client: AsyncClient) -> tuple[dict[str, str], Any]:
    """A private board of a team with one object of every kind; returns ids by path parameter."""
    team = await build_team(db)
    owner = team.headers["owner"]
    board = await create_board(db, team.workspace)
    board_list = await create_list(db, board)
    card = await create_card(db, board_list)
    label = await create_label(db, board)

    # Checklist changes answer with all checklists of the card
    checklists = (
        await client.post(
            f"/api/v1/cards/{card.id}/checklists", json={"title": "QA"}, headers=owner
        )
    ).json()["checklists"]
    checklist = checklists[0]
    checklists = (
        await client.post(
            f"/api/v1/checklists/{checklist['id']}/items", json={"text": "Check"}, headers=owner
        )
    ).json()["checklists"]
    item = checklists[0]["items"][0]
    comment = (
        await client.post(f"/api/v1/cards/{card.id}/comments", json={"text": "Hi"}, headers=owner)
    ).json()
    attachment = (
        await client.post(
            f"/api/v1/cards/{card.id}/attachments",
            files={"file": ("notes.txt", b"secret notes", "text/plain")},
            headers=owner,
        )
    ).json()
    invitation = (
        await client.post(
            f"/api/v1/workspaces/{team.workspace.id}/invitations",
            json={"role": "member"},
            headers=owner,
        )
    ).json()
    notification = Notification(
        user_id=team.users["owner"].id, actor_id=team.users["member"].id, type="card.assigned"
    )
    db.add(notification)
    await db.flush()

    ids = {
        "workspace_id": str(team.workspace.id),
        "board_id": str(board.id),
        "list_id": str(board_list.id),
        "card_id": str(card.id),
        "label_id": str(label.id),
        "user_id": team.id("member"),
        "checklist_id": checklist["id"],
        "item_id": item["id"],
        "comment_id": comment["id"],
        "attachment_id": attachment["id"],
        "invitation_id": invitation["id"],
        "notification_id": str(notification.id),
    }
    return ids, team


def _fill(text: str, ids: dict[str, str]) -> str:
    return re.sub(r"\{([^}]+)\}", lambda match: ids[match.group(1)], text)


@pytest.mark.parametrize(("method", "path"), SCOPED, ids=[f"{m} {p}" for m, p in SCOPED])
async def test_stranger_is_refused(
    client: AsyncClient, db: AsyncSession, method: str, path: str
) -> None:
    ids, team = await _team_objects(db, client)
    cards_before = await db.scalar(select(func.count()).select_from(Card))
    comments_before = await db.scalar(select(func.count()).select_from(Comment))

    kwargs: dict[str, Any] = {"headers": team.headers["outsider"]}
    if (method, path) in BODIES:
        body = BODIES[(method, path)]
        kwargs["json"] = {
            key: _fill(value, ids) if isinstance(value, str) else value
            for key, value in body.items()
        }
    elif (method, path) in UPLOADS:
        kwargs["files"] = {"file": ("planted.txt", b"planted", "text/plain")}
    response = await client.request(method, _fill(path, ids), **kwargs)

    assert response.status_code in (
        403,
        404,
    ), f"{method} {path} answered {response.status_code}: {response.text[:200]}"
    # Nothing leaked into the error and nothing changed
    assert ids["card_id"] not in response.text or "card_id" in path
    assert await db.scalar(select(func.count()).select_from(Card)) == cards_before
    assert await db.scalar(select(func.count()).select_from(Comment)) == comments_before


async def test_unknown_ids_look_the_same_as_foreign_ones(
    client: AsyncClient, db: AsyncSession
) -> None:
    """A stranger cannot tell a private board from a missing one."""
    ids, team = await _team_objects(db, client)
    headers = team.headers["outsider"]

    foreign = await client.get(f"/api/v1/boards/{ids['board_id']}", headers=headers)
    missing = await client.get(f"/api/v1/boards/{uuid.uuid4()}", headers=headers)

    assert foreign.status_code == missing.status_code == 404
    assert foreign.json()["error"]["code"] == missing.json()["error"]["code"]
