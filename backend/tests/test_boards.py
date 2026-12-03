"""Boards, visibility, archive, favorites and board members through the API."""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Board
from tests.factories import Team, build_team, create_board, create_user

API = "/api/v1"


@pytest.fixture
async def team(db: AsyncSession) -> Team:
    return await build_team(db)


@pytest.fixture
async def board(db: AsyncSession, team: Team) -> Board:
    """A private board created by the owner."""
    return await create_board(db, team.workspace, team.users["owner"])


def boards_url(team: Team) -> str:
    return f"{API}/workspaces/{team.workspace.id}/boards"


# --- Creating and listing ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("who", "status"),
    [("owner", 201), ("admin", 201), ("member", 201), ("viewer", 403), ("outsider", 404)],
)
async def test_who_can_create_boards(
    client: AsyncClient, team: Team, who: str, status: int
) -> None:
    response = await client.post(
        boards_url(team),
        json={"title": "Design", "background": "color:#C2410C", "description": "Mockups"},
        headers=team.headers[who],
    )

    assert response.status_code == status
    if status == 201:
        body = response.json()
        assert body["title"] == "Design"
        assert body["background"] == "color:#C2410C"
        assert body["workspace_name"] == "Diploma Team"
        assert body["is_public"] is False
        assert body["can_manage"] is True
        assert body["is_favorite"] is False


@pytest.mark.parametrize(
    "background",
    ["red", "color:#12345", "image:ftp://example.com/a.png", "image:javascript:alert(1)"],
)
async def test_background_is_validated(client: AsyncClient, team: Team, background: str) -> None:
    response = await client.post(
        boards_url(team),
        json={"title": "Design", "background": background},
        headers=team.headers["owner"],
    )
    assert response.status_code == 422


async def test_image_background_and_default(client: AsyncClient, team: Team) -> None:
    image = await client.post(
        boards_url(team),
        json={"title": "Photo", "background": "image:https://example.com/bg.jpg"},
        headers=team.headers["owner"],
    )
    default = await client.post(
        boards_url(team), json={"title": "Plain"}, headers=team.headers["owner"]
    )

    assert image.json()["background"] == "image:https://example.com/bg.jpg"
    assert default.json()["background"] == "color:#2B4FCF"


async def test_list_boards_and_archive(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    await create_board(db, team.workspace, title="Old", is_archived=True)

    active = await client.get(boards_url(team), headers=team.headers["viewer"])
    archived = await client.get(
        boards_url(team), params={"archived": "true"}, headers=team.headers["viewer"]
    )

    assert [b["title"] for b in active.json()] == ["TaskWave development"]
    assert [b["title"] for b in archived.json()] == ["Old"]
    assert active.json()[0]["my_role"] == "viewer"
    assert active.json()[0]["can_manage"] is False


async def test_outsider_cannot_list_workspace_boards(client: AsyncClient, team: Team) -> None:
    response = await client.get(boards_url(team), headers=team.headers["outsider"])
    assert response.status_code == 404


# --- Reading and visibility --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("who", "status"),
    [("owner", 200), ("admin", 200), ("member", 200), ("viewer", 200), ("outsider", 404)],
)
async def test_private_board_visibility(
    client: AsyncClient, team: Team, board: Board, who: str, status: int
) -> None:
    response = await client.get(f"{API}/boards/{board.id}", headers=team.headers[who])

    assert response.status_code == status
    if status == 404:
        assert response.json()["error"]["code"] == "board_not_found"


async def test_private_board_is_hidden_from_anonymous(client: AsyncClient, board: Board) -> None:
    response = await client.get(f"{API}/boards/{board.id}")
    assert response.status_code == 404


async def test_public_board_is_readable_but_not_writable_anonymously(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    public = await create_board(db, team.workspace, is_public=True)
    url = f"{API}/boards/{public.id}"

    anonymous = await client.get(url)
    assert anonymous.status_code == 200
    assert anonymous.json()["my_role"] == "viewer"
    assert anonymous.json()["can_manage"] is False

    assert (await client.patch(url, json={"title": "Hacked"})).status_code == 401
    assert (await client.delete(url)).status_code == 401

    # A signed-in stranger reads it as a viewer and still cannot change it
    stranger = await client.patch(url, json={"title": "Hacked"}, headers=team.headers["outsider"])
    assert stranger.status_code == 403


async def test_invalid_token_is_rejected_on_public_board(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    public = await create_board(db, team.workspace, is_public=True)

    response = await client.get(
        f"{API}/boards/{public.id}", headers={"Authorization": "Bearer broken"}
    )
    assert response.status_code == 401


# --- Settings: who may manage ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("who", "status"),
    [("owner", 200), ("admin", 200), ("member", 403), ("viewer", 403), ("outsider", 404)],
)
async def test_who_can_update_board(
    client: AsyncClient, team: Team, board: Board, who: str, status: int
) -> None:
    response = await client.patch(
        f"{API}/boards/{board.id}",
        json={"title": "Renamed", "is_public": True},
        headers=team.headers[who],
    )
    assert response.status_code == status


@pytest.mark.parametrize(
    ("who", "status"),
    [("owner", 204), ("admin", 204), ("member", 403), ("viewer", 403), ("outsider", 404)],
)
async def test_who_can_delete_board(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, who: str, status: int
) -> None:
    response = await client.delete(f"{API}/boards/{board.id}", headers=team.headers[who])

    assert response.status_code == status
    gone = await db.get(Board, board.id, populate_existing=True) is None
    assert gone is (status == 204)


async def test_member_manages_own_board_only(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    own = await create_board(db, team.workspace, team.users["member"], title="Mine")

    mine = await client.patch(
        f"{API}/boards/{own.id}", json={"description": "Notes"}, headers=team.headers["member"]
    )
    others = await client.patch(
        f"{API}/boards/{board.id}", json={"description": "Notes"}, headers=team.headers["member"]
    )

    assert mine.status_code == 200
    assert mine.json()["can_manage"] is True
    assert others.status_code == 403

    # A viewer who created a board earlier (e.g. was later demoted) cannot manage it
    viewer_board = await create_board(db, team.workspace, team.users["viewer"])
    response = await client.patch(
        f"{API}/boards/{viewer_board.id}", json={"title": "X"}, headers=team.headers["viewer"]
    )
    assert response.status_code == 403


async def test_update_fields_archive_and_restore(
    client: AsyncClient, team: Team, board: Board
) -> None:
    url = f"{API}/boards/{board.id}"
    headers = team.headers["admin"]

    updated = await client.patch(
        url,
        json={"title": " New title ", "description": "About", "background": "color:#1F8A5B"},
        headers=headers,
    )
    assert updated.json()["title"] == "New title"
    assert updated.json()["description"] == "About"
    assert updated.json()["background"] == "color:#1F8A5B"

    # null leaves a field unchanged
    unchanged = await client.patch(url, json={"title": None}, headers=headers)
    assert unchanged.json()["title"] == "New title"

    archived = await client.patch(url, json={"is_archived": True}, headers=headers)
    assert archived.json()["is_archived"] is True
    assert archived.json()["archived_at"] is not None

    restored = await client.patch(url, json={"is_archived": False}, headers=headers)
    assert restored.json()["is_archived"] is False
    assert restored.json()["archived_at"] is None


# --- Favorites ---------------------------------------------------------------------------------


async def test_favorites(client: AsyncClient, db: AsyncSession, team: Team, board: Board) -> None:
    headers = team.headers["member"]
    second = await create_board(db, team.workspace, title="Design")

    assert (
        await client.put(f"{API}/boards/{second.id}/favorite", headers=headers)
    ).status_code == 204
    assert (
        await client.put(f"{API}/boards/{board.id}/favorite", headers=headers)
    ).status_code == 204
    # Idempotent
    assert (
        await client.put(f"{API}/boards/{board.id}/favorite", headers=headers)
    ).status_code == 204

    favorites = await client.get(f"{API}/boards/favorites", headers=headers)
    assert [b["title"] for b in favorites.json()] == ["Design", "TaskWave development"]
    assert all(b["is_favorite"] for b in favorites.json())

    listed = await client.get(boards_url(team), headers=headers)
    assert {b["title"]: b["is_favorite"] for b in listed.json()} == {
        "TaskWave development": True,
        "Design": True,
    }
    # Favorites are personal
    other = await client.get(f"{API}/boards/favorites", headers=team.headers["owner"])
    assert other.json() == []

    await client.delete(f"{API}/boards/{second.id}/favorite", headers=headers)
    await client.patch(
        f"{API}/boards/{board.id}", json={"is_archived": True}, headers=team.headers["owner"]
    )
    # Unfavorited and archived boards are not listed
    favorites = await client.get(f"{API}/boards/favorites", headers=headers)
    assert favorites.json() == []


async def test_favorites_require_access(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    private = await client.put(
        f"{API}/boards/{board.id}/favorite", headers=team.headers["outsider"]
    )
    assert private.status_code == 404

    public = await create_board(db, team.workspace, is_public=True, title="Public")
    allowed = await client.put(
        f"{API}/boards/{public.id}/favorite", headers=team.headers["outsider"]
    )
    assert allowed.status_code == 204
    favorites = await client.get(f"{API}/boards/favorites", headers=team.headers["outsider"])
    assert [b["title"] for b in favorites.json()] == ["Public"]

    # Lost access (board made private) hides it from favorites
    await client.patch(
        f"{API}/boards/{public.id}", json={"is_public": False}, headers=team.headers["owner"]
    )
    favorites = await client.get(f"{API}/boards/favorites", headers=team.headers["outsider"])
    assert favorites.json() == []


# --- Board members -----------------------------------------------------------------------------


async def test_board_member_gets_access_to_one_board(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    other = await create_board(db, team.workspace, title="Other")
    outsider = team.headers["outsider"]

    added = await client.post(
        f"{API}/boards/{board.id}/members",
        json={"email": team.users["outsider"].email, "role": "member"},
        headers=team.headers["admin"],
    )
    assert added.status_code == 201
    assert added.json()["user"]["id"] == team.id("outsider")

    seen = await client.get(f"{API}/boards/{board.id}", headers=outsider)
    assert seen.status_code == 200
    assert seen.json()["my_role"] == "member"
    assert (await client.get(f"{API}/boards/{other.id}", headers=outsider)).status_code == 404
    assert (await client.get(boards_url(team), headers=outsider)).status_code == 404

    shared = await client.get(f"{API}/boards/shared", headers=outsider)
    assert [b["title"] for b in shared.json()] == ["TaskWave development"]
    # Workspace members do not see their own workspace boards as "shared"
    assert (await client.get(f"{API}/boards/shared", headers=team.headers["member"])).json() == []

    members = await client.get(f"{API}/boards/{board.id}/members", headers=outsider)
    assert [m["role"] for m in members.json()] == ["member"]


async def test_board_role_raises_workspace_role(
    client: AsyncClient, team: Team, board: Board
) -> None:
    await client.post(
        f"{API}/boards/{board.id}/members",
        json={"email": team.users["viewer"].email, "role": "admin"},
        headers=team.headers["owner"],
    )

    response = await client.patch(
        f"{API}/boards/{board.id}", json={"title": "By viewer"}, headers=team.headers["viewer"]
    )
    assert response.status_code == 200
    assert response.json()["my_role"] == "admin"


@pytest.mark.parametrize(
    ("who", "role", "status"),
    [
        ("owner", "admin", 201),
        ("admin", "admin", 201),
        ("admin", "owner", 400),
        ("member", "viewer", 403),
        ("viewer", "viewer", 403),
        ("outsider", "viewer", 404),
    ],
)
async def test_who_can_add_board_members(
    client: AsyncClient,
    db: AsyncSession,
    team: Team,
    board: Board,
    who: str,
    role: str,
    status: int,
) -> None:
    guest = await create_user(db, email="guest@example.com")

    response = await client.post(
        f"{API}/boards/{board.id}/members",
        json={"email": guest.email, "role": role},
        headers=team.headers[who],
    )
    assert response.status_code == status


async def test_board_member_errors_and_removal(
    client: AsyncClient, team: Team, board: Board
) -> None:
    url = f"{API}/boards/{board.id}/members"
    admin = team.headers["admin"]

    unknown = await client.post(url, json={"email": "nobody@example.com"}, headers=admin)
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "user_not_found"

    await client.post(url, json={"email": team.users["outsider"].email}, headers=admin)
    duplicate = await client.post(url, json={"email": team.users["outsider"].email}, headers=admin)
    assert duplicate.status_code == 409

    changed = await client.patch(
        f"{url}/{team.id('outsider')}", json={"role": "viewer"}, headers=admin
    )
    assert changed.json()["role"] == "viewer"

    # The outsider can leave the board on their own
    left = await client.delete(f"{url}/{team.id('outsider')}", headers=team.headers["outsider"])
    assert left.status_code == 204
    assert (
        await client.get(f"{API}/boards/{board.id}", headers=team.headers["outsider"])
    ).status_code == 404
