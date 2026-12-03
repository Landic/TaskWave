"""Workspaces, members and invitations through the API."""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Invitation, Workspace
from tests.factories import Team, auth_headers, build_team, register, user_with_headers

API = "/api/v1"


@pytest.fixture
async def team(db: AsyncSession) -> Team:
    return await build_team(db)


def ws_url(team: Team, suffix: str = "") -> str:
    return f"{API}/workspaces/{team.workspace.id}{suffix}"


# --- Workspaces --------------------------------------------------------------------------------


async def test_sign_up_creates_personal_workspace(client: AsyncClient) -> None:
    data = await register(client, name="Anna")

    response = await client.get(f"{API}/workspaces", headers=auth_headers(data["access_token"]))

    assert response.status_code == 200
    [personal] = response.json()
    assert personal["name"] == "Personal"
    assert personal["is_personal"] is True
    assert personal["my_role"] == "owner"
    assert personal["members_count"] == 1


async def test_create_and_list_workspaces(client: AsyncClient) -> None:
    headers = auth_headers((await register(client))["access_token"])

    created = await client.post(
        f"{API}/workspaces", json={"name": "  Diploma Team "}, headers=headers
    )
    assert created.status_code == 201
    assert created.json()["name"] == "Diploma Team"
    assert created.json()["my_role"] == "owner"

    names = [w["name"] for w in (await client.get(f"{API}/workspaces", headers=headers)).json()]
    # Shared workspaces first, the personal one last (mockup page 2)
    assert names == ["Diploma Team", "Personal"]


async def test_workspace_name_is_validated(client: AsyncClient, team: Team) -> None:
    response = await client.post(
        f"{API}/workspaces", json={"name": "   "}, headers=team.headers["owner"]
    )
    assert response.status_code == 422


@pytest.mark.parametrize(
    ("who", "status"),
    [("owner", 200), ("admin", 200), ("member", 200), ("viewer", 200), ("outsider", 404)],
)
async def test_get_workspace(client: AsyncClient, team: Team, who: str, status: int) -> None:
    response = await client.get(ws_url(team), headers=team.headers[who])

    assert response.status_code == status
    if status == 200:
        assert response.json()["my_role"] == who
        assert response.json()["members_count"] == 4
    else:
        assert response.json()["error"]["code"] == "workspace_not_found"


@pytest.mark.parametrize(
    ("who", "status"),
    [("owner", 200), ("admin", 200), ("member", 403), ("viewer", 403), ("outsider", 404)],
)
async def test_rename_workspace(client: AsyncClient, team: Team, who: str, status: int) -> None:
    response = await client.patch(ws_url(team), json={"name": "Renamed"}, headers=team.headers[who])

    assert response.status_code == status


@pytest.mark.parametrize(
    ("who", "status"),
    [("owner", 204), ("admin", 403), ("member", 403), ("viewer", 403), ("outsider", 404)],
)
async def test_delete_workspace(
    client: AsyncClient, db: AsyncSession, team: Team, who: str, status: int
) -> None:
    response = await client.delete(ws_url(team), headers=team.headers[who])

    assert response.status_code == status
    exists = await db.get(Workspace, team.workspace.id, populate_existing=True)
    assert (exists is None) is (status == 204)


async def test_personal_workspace_cannot_be_deleted_or_shared(client: AsyncClient) -> None:
    headers = auth_headers((await register(client))["access_token"])
    [personal] = (await client.get(f"{API}/workspaces", headers=headers)).json()
    url = f"{API}/workspaces/{personal['id']}"

    deleted = await client.delete(url, headers=headers)
    invited = await client.post(
        f"{url}/members", json={"email": "friend@example.com"}, headers=headers
    )
    link = await client.post(f"{url}/invitations", json={}, headers=headers)

    for response in (deleted, invited, link):
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "personal_workspace"


# --- Members -----------------------------------------------------------------------------------


async def test_list_members_sorted_by_role(client: AsyncClient, team: Team) -> None:
    response = await client.get(ws_url(team, "/members"), headers=team.headers["viewer"])

    assert response.status_code == 200
    assert [m["role"] for m in response.json()] == ["owner", "admin", "member", "viewer"]
    assert response.json()[0]["user"]["name"] == "Owner"


async def test_add_existing_user_joins_immediately(client: AsyncClient, team: Team) -> None:
    response = await client.post(
        ws_url(team, "/members"),
        json={"email": team.users["outsider"].email.upper(), "role": "member"},
        headers=team.headers["admin"],
    )

    assert response.status_code == 201
    assert response.json()["status"] == "added"
    assert response.json()["member"]["user"]["id"] == team.id("outsider")
    joined = await client.get(ws_url(team), headers=team.headers["outsider"])
    assert joined.json()["my_role"] == "member"

    again = await client.post(
        ws_url(team, "/members"),
        json={"email": team.users["outsider"].email},
        headers=team.headers["admin"],
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "already_member"


async def test_add_unknown_email_creates_invitation_and_sign_up_joins(
    client: AsyncClient, make_client, team: Team
) -> None:
    response = await client.post(
        ws_url(team, "/members"),
        json={"email": "newcomer@example.com", "role": "viewer"},
        headers=team.headers["owner"],
    )

    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "invited"
    assert body["invitation"]["email"] == "newcomer@example.com"
    assert body["invitation"]["url"] == f"/invite/{body['invitation']['token']}"

    # Signing up with the invited address joins the workspace automatically
    newcomer = await register(make_client(), email="newcomer@example.com")
    workspaces = await client.get(
        f"{API}/workspaces", headers=auth_headers(newcomer["access_token"])
    )
    roles = {w["name"]: w["my_role"] for w in workspaces.json()}
    assert roles == {"Diploma Team": "viewer", "Personal": "owner"}


@pytest.mark.parametrize(
    ("who", "role", "status"),
    [
        ("owner", "owner", 201),
        ("admin", "admin", 201),
        ("admin", "owner", 403),
        ("member", "viewer", 403),
        ("viewer", "viewer", 403),
        ("outsider", "viewer", 404),
    ],
)
async def test_who_can_add_members(
    client: AsyncClient, team: Team, who: str, role: str, status: int
) -> None:
    response = await client.post(
        ws_url(team, "/members"),
        json={"email": "someone@example.com", "role": role},
        headers=team.headers[who],
    )
    assert response.status_code == status


@pytest.mark.parametrize(
    ("who", "target", "role", "status"),
    [
        ("admin", "member", "admin", 200),
        ("admin", "viewer", "member", 200),
        ("admin", "member", "owner", 403),
        ("admin", "owner", "member", 403),
        ("owner", "admin", "owner", 200),
        ("member", "viewer", "member", 403),
        ("viewer", "member", "viewer", 403),
    ],
)
async def test_change_member_role(
    client: AsyncClient, team: Team, who: str, target: str, role: str, status: int
) -> None:
    response = await client.patch(
        ws_url(team, f"/members/{team.id(target)}"), json={"role": role}, headers=team.headers[who]
    )

    assert response.status_code == status
    if status == 200:
        assert response.json()["role"] == role


async def test_last_owner_cannot_be_demoted_or_leave(client: AsyncClient, team: Team) -> None:
    owner_url = ws_url(team, f"/members/{team.id('owner')}")

    demoted = await client.patch(owner_url, json={"role": "admin"}, headers=team.headers["owner"])
    left = await client.delete(owner_url, headers=team.headers["owner"])

    for response in (demoted, left):
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "last_owner"

    # With a second owner the first one may step down
    promoted = await client.patch(
        ws_url(team, f"/members/{team.id('admin')}"),
        json={"role": "owner"},
        headers=team.headers["owner"],
    )
    assert promoted.status_code == 200
    stepped_down = await client.patch(
        owner_url, json={"role": "member"}, headers=team.headers["owner"]
    )
    assert stepped_down.status_code == 200


@pytest.mark.parametrize(
    ("who", "target", "status"),
    [
        ("admin", "member", 204),
        ("admin", "viewer", 204),
        ("admin", "owner", 403),
        ("member", "viewer", 403),
        ("member", "member", 204),  # leaving
        ("viewer", "viewer", 204),  # leaving
        ("owner", "admin", 204),
    ],
)
async def test_remove_member(
    client: AsyncClient, team: Team, who: str, target: str, status: int
) -> None:
    response = await client.delete(
        ws_url(team, f"/members/{team.id(target)}"), headers=team.headers[who]
    )

    assert response.status_code == status
    if status == 204:
        gone = await client.get(ws_url(team), headers=team.headers[target])
        assert gone.status_code == 404


async def test_remove_unknown_member(client: AsyncClient, team: Team) -> None:
    response = await client.delete(
        ws_url(team, f"/members/{team.id('outsider')}"), headers=team.headers["owner"]
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "member_not_found"


# --- Invitation links --------------------------------------------------------------------------


async def create_link(client: AsyncClient, team: Team, role: str = "member") -> dict[str, str]:
    response = await client.post(
        ws_url(team, "/invitations"), json={"role": role}, headers=team.headers["admin"]
    )
    assert response.status_code == 201, response.text
    return dict(response.json())


async def test_invitation_link_flow(client: AsyncClient, db: AsyncSession, team: Team) -> None:
    link = await create_link(client, team, role="member")

    preview = await client.get(f"{API}/invitations/{link['token']}")
    assert preview.status_code == 200
    assert preview.json()["workspace"]["name"] == "Diploma Team"
    assert preview.json()["invited_by"] == "Admin"
    assert preview.json()["role"] == "member"

    accepted = await client.post(
        f"{API}/invitations/{link['token']}/accept", headers=team.headers["outsider"]
    )
    assert accepted.status_code == 200
    assert accepted.json()["my_role"] == "member"
    assert accepted.json()["members_count"] == 5

    # Link invitations can be used by several people until they expire
    _, other_headers = await user_with_headers(db, name="Ira")
    second = await client.post(f"{API}/invitations/{link['token']}/accept", headers=other_headers)
    assert second.status_code == 200

    # Accepting again as a member keeps the current role
    viewer_accepts = await client.post(
        f"{API}/invitations/{link['token']}/accept", headers=team.headers["viewer"]
    )
    assert viewer_accepts.json()["my_role"] == "viewer"


async def test_invitation_errors(client: AsyncClient, db: AsyncSession, team: Team) -> None:
    unknown = await client.get(f"{API}/invitations/no-such-token")
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "invitation_not_found"

    expired = await create_link(client, team)
    invitation = await db.scalar(select(Invitation).where(Invitation.id == expired["id"]))
    assert invitation is not None
    invitation.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db.flush()
    for response in (
        await client.get(f"{API}/invitations/{expired['token']}"),
        await client.post(
            f"{API}/invitations/{expired['token']}/accept", headers=team.headers["outsider"]
        ),
    ):
        assert response.status_code == 410
        assert response.json()["error"]["code"] == "invitation_expired"

    revoked = await create_link(client, team)
    deleted = await client.delete(
        ws_url(team, f"/invitations/{revoked['id']}"), headers=team.headers["admin"]
    )
    assert deleted.status_code == 204
    response = await client.get(f"{API}/invitations/{revoked['token']}")
    assert response.status_code == 410
    assert response.json()["error"]["code"] == "invitation_revoked"


async def test_email_invitation_is_bound_to_the_address(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    invited = await client.post(
        ws_url(team, "/members"),
        json={"email": "ira@example.com", "role": "member"},
        headers=team.headers["admin"],
    )
    token = invited.json()["invitation"]["token"]

    wrong = await client.post(f"{API}/invitations/{token}/accept", headers=team.headers["outsider"])
    assert wrong.status_code == 403
    assert wrong.json()["error"]["code"] == "invitation_email_mismatch"

    _, ira_headers = await user_with_headers(db, email="ira@example.com")
    accepted = await client.post(f"{API}/invitations/{token}/accept", headers=ira_headers)
    assert accepted.status_code == 200

    used = await client.post(f"{API}/invitations/{token}/accept", headers=ira_headers)
    assert used.status_code == 410
    assert used.json()["error"]["code"] == "invitation_used"


async def test_new_email_invitation_replaces_the_old_one(client: AsyncClient, team: Team) -> None:
    first = await client.post(
        ws_url(team, "/members"), json={"email": "ira@example.com"}, headers=team.headers["admin"]
    )
    await client.post(
        ws_url(team, "/members"), json={"email": "ira@example.com"}, headers=team.headers["admin"]
    )

    old = await client.get(f"{API}/invitations/{first.json()['invitation']['token']}")
    assert old.status_code == 410

    pending = await client.get(ws_url(team, "/invitations"), headers=team.headers["admin"])
    assert [i["email"] for i in pending.json()] == ["ira@example.com"]
    assert pending.json()[0]["token"] is None  # tokens are shown only once


@pytest.mark.parametrize(
    ("who", "role", "status"),
    [
        ("owner", "owner", 201),
        ("admin", "admin", 201),
        ("admin", "owner", 403),
        ("member", "member", 403),
        ("viewer", "viewer", 403),
        ("outsider", "viewer", 404),
    ],
)
async def test_who_can_create_links(
    client: AsyncClient, team: Team, who: str, role: str, status: int
) -> None:
    response = await client.post(
        ws_url(team, "/invitations"), json={"role": role}, headers=team.headers[who]
    )
    assert response.status_code == status


async def test_deleting_workspace_removes_memberships(client: AsyncClient, team: Team) -> None:
    await client.delete(ws_url(team), headers=team.headers["owner"])

    response = await client.get(f"{API}/workspaces", headers=team.headers["member"])
    assert response.json() == []
