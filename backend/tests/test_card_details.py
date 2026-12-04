"""Labels, assignees, checklists and notifications (T10)."""

import itertools
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.events import DomainEvent
from app.models import DEFAULT_LABELS, Board, BoardMember, Card, Label, Notification, Role
from app.services.ordering import MIN_GAP
from tests.factories import (
    Team,
    build_team,
    create_board,
    create_card,
    create_label,
    create_list,
    create_workspace,
    user_with_headers,
)

API = "/api/v1"


@pytest.fixture
async def team(db: AsyncSession) -> Team:
    return await build_team(db)


@pytest.fixture
async def board(db: AsyncSession, team: Team) -> Board:
    return await create_board(db, team.workspace, team.users["owner"])


@pytest.fixture
async def card(db: AsyncSession, board: Board) -> Card:
    return await create_card(db, await create_list(db, board), "Login page")


def preview_of(body: dict, card_id: uuid.UUID | str) -> dict:
    for lst in body["lists"]:
        for item in lst["cards"]:
            if item["id"] == str(card_id):
                return item
    raise AssertionError("card not on the board")


# --- Labels -----------------------------------------------------------------------------------


async def test_new_board_gets_default_labels_in_order(client: AsyncClient, team: Team) -> None:
    response = await client.post(
        f"{API}/workspaces/{team.workspace.id}/boards",
        json={"title": "Fresh"},
        headers=team.headers["member"],
    )
    assert response.status_code == 201, response.text
    labels = await client.get(
        f"{API}/boards/{response.json()['id']}/labels", headers=team.headers["viewer"]
    )
    assert [(item["name"], item["color"]) for item in labels.json()] == [
        (name, color.value) for name, color in DEFAULT_LABELS
    ]
    detail = await client.get(
        f"{API}/boards/{response.json()['id']}", headers=team.headers["viewer"]
    )
    assert [item["name"] for item in detail.json()["labels"]] == [n for n, _ in DEFAULT_LABELS]


async def test_label_crud_and_events(
    client: AsyncClient, team: Team, board: Board, published: list[DomainEvent]
) -> None:
    headers = team.headers["member"]
    created = await client.post(
        f"{API}/boards/{board.id}/labels", json={"name": "  QA ", "color": "pink"}, headers=headers
    )
    assert created.status_code == 201, created.text
    label = created.json()
    assert (label["name"], label["color"]) == ("QA", "pink")

    color_only = await client.post(
        f"{API}/boards/{board.id}/labels", json={"color": "slate"}, headers=headers
    )
    assert color_only.json()["name"] == ""

    updated = await client.patch(
        f"{API}/labels/{label['id']}", json={"name": "Testing", "color": "green"}, headers=headers
    )
    assert updated.json()["name"] == "Testing"
    assert updated.json()["color"] == "green"

    bad = await client.post(
        f"{API}/boards/{board.id}/labels", json={"name": "x", "color": "gold"}, headers=headers
    )
    assert bad.status_code == 422
    too_long = await client.post(
        f"{API}/boards/{board.id}/labels", json={"name": "x" * 31, "color": "red"}, headers=headers
    )
    assert too_long.status_code == 422

    deleted = await client.delete(f"{API}/labels/{label['id']}", headers=headers)
    assert deleted.status_code == 204
    assert [e.type for e in published] == [
        "label.created",
        "label.created",
        "label.updated",
        "label.deleted",
    ]


async def test_label_permissions(
    client: AsyncClient, team: Team, board: Board, db: AsyncSession
) -> None:
    label = await create_label(db, board)
    viewer = team.headers["viewer"]
    outsider = team.headers["outsider"]
    assert (await client.get(f"{API}/boards/{board.id}/labels", headers=viewer)).status_code == 200
    create = await client.post(
        f"{API}/boards/{board.id}/labels", json={"color": "red"}, headers=viewer
    )
    assert create.status_code == 403
    assert (
        await client.patch(f"{API}/labels/{label.id}", json={}, headers=viewer)
    ).status_code == 403
    assert (await client.delete(f"{API}/labels/{label.id}", headers=outsider)).status_code == 404
    anonymous = await client.get(f"{API}/boards/{board.id}/labels")
    assert anonymous.status_code == 404


async def test_public_board_labels_are_readable_anonymously(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    public = await create_board(db, team.workspace, is_public=True)
    await create_label(db, public, "Docs")
    response = await client.get(f"{API}/boards/{public.id}/labels")
    assert response.status_code == 200
    assert [item["name"] for item in response.json()] == ["Docs"]


async def test_board_label_limit(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    db.add_all(Label(board_id=board.id, name=f"L{i}", color="red") for i in range(50))
    await db.flush()
    response = await client.post(
        f"{API}/boards/{board.id}/labels", json={"color": "red"}, headers=team.headers["member"]
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "too_many_labels"


async def test_put_and_remove_card_labels(
    client: AsyncClient,
    db: AsyncSession,
    team: Team,
    board: Board,
    card: Card,
    published: list[DomainEvent],
) -> None:
    headers = team.headers["member"]
    frontend = await create_label(db, board, "Frontend")
    ui = await create_label(db, board, "UI", "violet")

    first = await client.put(f"{API}/cards/{card.id}/labels/{ui.id}", headers=headers)
    second = await client.put(f"{API}/cards/{card.id}/labels/{frontend.id}", headers=headers)
    again = await client.put(f"{API}/cards/{card.id}/labels/{frontend.id}", headers=headers)
    assert first.status_code == second.status_code == again.status_code == 200
    # Board order (creation), not the order they were put on
    assert [item["name"] for item in again.json()["labels"]] == ["Frontend", "UI"]

    detail = (await client.get(f"{API}/boards/{board.id}", headers=headers)).json()
    assert preview_of(detail, card.id)["label_ids"] == [str(frontend.id), str(ui.id)]

    removed = await client.delete(f"{API}/cards/{card.id}/labels/{ui.id}", headers=headers)
    assert [item["name"] for item in removed.json()["labels"]] == ["Frontend"]
    removed_again = await client.delete(f"{API}/cards/{card.id}/labels/{ui.id}", headers=headers)
    assert removed_again.status_code == 200

    # The repeated PUT and DELETE change nothing and announce nothing
    assert [e.type for e in published] == ["card.updated"] * 3
    assert published[-1].data["card"]["label_ids"] == [str(frontend.id)]

    history = (await client.get(f"{API}/cards/{card.id}/activity", headers=headers)).json()
    assert [item["action"] for item in history["items"]] == [
        "card.label_removed",
        "card.label_added",
        "card.label_added",
    ]


async def test_label_of_another_board_is_refused(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card
) -> None:
    other = await create_board(db, team.workspace, title="Other")
    foreign = await create_label(db, other)
    response = await client.put(
        f"{API}/cards/{card.id}/labels/{foreign.id}", headers=team.headers["member"]
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "label_not_found"
    missing = await client.put(
        f"{API}/cards/{card.id}/labels/{uuid.uuid4()}", headers=team.headers["member"]
    )
    assert missing.status_code == 404


async def test_deleting_a_label_removes_it_from_cards(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, card: Card
) -> None:
    headers = team.headers["member"]
    label = await create_label(db, board)
    await client.put(f"{API}/cards/{card.id}/labels/{label.id}", headers=headers)
    await client.delete(f"{API}/labels/{label.id}", headers=headers)
    response = await client.get(f"{API}/cards/{card.id}", headers=headers)
    assert response.json()["labels"] == []


async def test_viewer_cannot_change_card_labels(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, card: Card
) -> None:
    label = await create_label(db, board)
    response = await client.put(
        f"{API}/cards/{card.id}/labels/{label.id}", headers=team.headers["viewer"]
    )
    assert response.status_code == 403


# --- Assignees --------------------------------------------------------------------------------


async def test_assign_members_and_notify(
    client: AsyncClient,
    db: AsyncSession,
    team: Team,
    board: Board,
    card: Card,
    published: list[DomainEvent],
) -> None:
    headers = team.headers["member"]
    assigned = await client.put(
        f"{API}/cards/{card.id}/members/{team.id('admin')}", headers=headers
    )
    assert assigned.status_code == 200, assigned.text
    assert [item["name"] for item in assigned.json()["members"]] == ["Admin"]

    # Self-assignment: no notification to yourself
    await client.put(f"{API}/cards/{card.id}/members/{team.id('member')}", headers=headers)
    again = await client.put(f"{API}/cards/{card.id}/members/{team.id('admin')}", headers=headers)
    assert [item["name"] for item in again.json()["members"]] == ["Admin", "Member"]

    notifications = list(await db.scalars(select(Notification)))
    assert len(notifications) == 1
    note = notifications[0]
    assert note.user_id == team.users["admin"].id
    assert note.actor_id == team.users["member"].id
    assert note.type == "card.assigned"
    assert note.payload == {
        "board_id": str(board.id),
        "board_title": board.title,
        "card_id": str(card.id),
        "card_title": "Login page",
    }

    user_events = [e for e in published if e.user_id is not None]
    assert [(e.type, e.channel) for e in user_events] == [
        ("notification.created", f"user:{team.id('admin')}")
    ]
    board_events = [e for e in published if e.user_id is None]
    assert [e.type for e in board_events] == ["card.updated"] * 2
    assert board_events[-1].data["card"]["member_ids"] == [team.id("admin"), team.id("member")]

    removed = await client.delete(
        f"{API}/cards/{card.id}/members/{team.id('admin')}", headers=headers
    )
    assert [item["name"] for item in removed.json()["members"]] == ["Member"]
    history = (await client.get(f"{API}/cards/{card.id}/activity", headers=headers)).json()
    assert history["items"][0]["action"] == "card.member_removed"
    assert history["items"][0]["payload"]["member"] == "Admin"


async def test_only_board_or_workspace_members_can_be_assigned(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card, board: Board
) -> None:
    headers = team.headers["member"]
    outsider = await client.put(
        f"{API}/cards/{card.id}/members/{team.id('outsider')}", headers=headers
    )
    assert outsider.status_code == 404
    assert outsider.json()["error"]["code"] == "member_not_found"
    unknown = await client.put(f"{API}/cards/{card.id}/members/{uuid.uuid4()}", headers=headers)
    assert unknown.status_code == 404

    # Seeing a public board is not membership
    board.is_public = True
    await db.flush()
    still_refused = await client.put(
        f"{API}/cards/{card.id}/members/{team.id('outsider')}", headers=headers
    )
    assert still_refused.status_code == 404

    db.add(BoardMember(board_id=board.id, user_id=team.users["outsider"].id, role=Role.MEMBER))
    await db.flush()
    guest = await client.put(
        f"{API}/cards/{card.id}/members/{team.id('outsider')}", headers=headers
    )
    assert guest.status_code == 200
    assert [item["name"] for item in guest.json()["members"]] == ["Outsider"]


# --- Checklists -------------------------------------------------------------------------------


async def make_checklist(
    client: AsyncClient, card: Card, headers: dict[str, str], title: str, items: list[str]
) -> dict:
    response = await client.post(
        f"{API}/cards/{card.id}/checklists", json={"title": title}, headers=headers
    )
    assert response.status_code == 201, response.text
    checklist = response.json()["checklists"][-1]
    for text in items:
        response = await client.post(
            f"{API}/checklists/{checklist['id']}/items", json={"text": text}, headers=headers
        )
        assert response.status_code == 201, response.text
    return next(c for c in response.json()["checklists"] if c["id"] == checklist["id"])


async def test_checklist_progress_on_card_and_board(
    client: AsyncClient,
    team: Team,
    board: Board,
    card: Card,
    published: list[DomainEvent],
) -> None:
    headers = team.headers["member"]
    checklist = await make_checklist(
        client, card, headers, "Definition of done", [f"Step {i}" for i in range(1, 7)]
    )
    assert [item["text"] for item in checklist["items"]] == [f"Step {i}" for i in range(1, 7)]

    for item in checklist["items"][:2]:
        toggled = await client.patch(
            f"{API}/checklist-items/{item['id']}", json={"is_done": True}, headers=headers
        )
        assert toggled.status_code == 200, toggled.text

    detail = (await client.get(f"{API}/boards/{board.id}", headers=headers)).json()
    tile = preview_of(detail, card.id)
    assert (tile["checklist_done"], tile["checklist_total"]) == (2, 6)
    # The tile and then the checklists of an open card window
    assert [event.type for event in published[-2:]] == ["card.updated", "checklist.updated"]
    assert published[-2].data["card"]["checklist_done"] == 2
    assert published[-1].data["checklists"][0]["items"][1]["is_done"] is True

    full = (await client.get(f"{API}/cards/{card.id}", headers=headers)).json()
    assert [item["is_done"] for item in full["checklists"][0]["items"]] == [True, True] + [
        False
    ] * 4

    undone = await client.patch(
        f"{API}/checklist-items/{checklist['items'][0]['id']}",
        json={"is_done": False},
        headers=headers,
    )
    items = undone.json()["checklists"][0]["items"]
    assert sum(item["is_done"] for item in items) == 1

    history = (await client.get(f"{API}/cards/{card.id}/activity", headers=headers)).json()
    assert [item["action"] for item in history["items"]] == [
        "checklist.item_uncompleted",
        "checklist.item_completed",
        "checklist.item_completed",
        "checklist.created",
    ]


async def test_checklist_and_item_ordering(client: AsyncClient, team: Team, card: Card) -> None:
    headers = team.headers["member"]
    first = await make_checklist(client, card, headers, "First", ["a", "c"])
    second = await make_checklist(client, card, headers, "Second", ["x"])

    # A checklist before another one
    moved = await client.patch(
        f"{API}/checklists/{second['id']}", json={"before_id": first["id"]}, headers=headers
    )
    assert [c["title"] for c in moved.json()["checklists"]] == ["Second", "First"]

    # An item between two others
    inserted = await client.post(
        f"{API}/checklists/{first['id']}/items",
        json={"text": "b", "after_id": first["items"][0]["id"]},
        headers=headers,
    )
    by_title = {c["title"]: c for c in inserted.json()["checklists"]}
    assert [item["text"] for item in by_title["First"]["items"]] == ["a", "b", "c"]

    # Reorder inside a checklist, then into another checklist of the card
    last = by_title["First"]["items"][2]
    reordered = await client.patch(
        f"{API}/checklist-items/{last['id']}",
        json={"after_id": None, "before_id": first["items"][0]["id"]},
        headers=headers,
    )
    by_title = {c["title"]: c for c in reordered.json()["checklists"]}
    assert [item["text"] for item in by_title["First"]["items"]] == ["c", "a", "b"]

    across = await client.patch(
        f"{API}/checklist-items/{last['id']}",
        json={"checklist_id": second["id"], "text": "c!"},
        headers=headers,
    )
    by_title = {c["title"]: c for c in across.json()["checklists"]}
    assert [item["text"] for item in by_title["First"]["items"]] == ["a", "b"]
    assert [item["text"] for item in by_title["Second"]["items"]] == ["x", "c!"]

    renamed = await client.patch(
        f"{API}/checklists/{first['id']}", json={"title": "Renamed"}, headers=headers
    )
    assert [c["title"] for c in renamed.json()["checklists"]] == ["Second", "Renamed"]


async def test_dense_checklist_positions_are_renumbered(
    client: AsyncClient, team: Team, card: Card
) -> None:
    headers = team.headers["member"]
    checklist = await make_checklist(client, card, headers, "Dense", ["a", "z"])
    anchor = checklist["items"][0]["id"]
    for i in range(60):
        response = await client.post(
            f"{API}/checklists/{checklist['id']}/items",
            json={"text": f"n{i}", "after_id": anchor},
            headers=headers,
        )
        assert response.status_code == 201
    items = response.json()["checklists"][0]["items"]
    assert [item["text"] for item in items][:2] == ["a", "n59"]
    assert items[-1]["text"] == "z"
    positions = [item["position"] for item in items]
    assert all(b - a >= MIN_GAP for a, b in itertools.pairwise(positions))


async def test_items_move_only_within_the_card(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, card: Card
) -> None:
    headers = team.headers["member"]
    mine = await make_checklist(client, card, headers, "Mine", ["a"])
    other_card = await create_card(db, await create_list(db, board, "Other"), "Other")
    theirs = await make_checklist(client, other_card, headers, "Theirs", [])
    response = await client.patch(
        f"{API}/checklist-items/{mine['items'][0]['id']}",
        json={"checklist_id": theirs["id"]},
        headers=headers,
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "checklist_not_found"

    self_anchor = await client.patch(
        f"{API}/checklist-items/{mine['items'][0]['id']}",
        json={"after_id": mine["items"][0]["id"]},
        headers=headers,
    )
    assert self_anchor.status_code == 422 or self_anchor.status_code == 400
    foreign_anchor = await client.post(
        f"{API}/checklists/{theirs['id']}/items",
        json={"text": "x", "after_id": mine["items"][0]["id"]},
        headers=headers,
    )
    assert foreign_anchor.json()["error"]["code"] == "invalid_anchor"


async def test_delete_items_and_checklists(
    client: AsyncClient, team: Team, board: Board, card: Card
) -> None:
    headers = team.headers["member"]
    checklist = await make_checklist(client, card, headers, "Temp", ["a", "b"])
    item = checklist["items"][0]
    assert (
        await client.delete(f"{API}/checklist-items/{item['id']}", headers=headers)
    ).status_code == 204
    tile = preview_of(
        (await client.get(f"{API}/boards/{board.id}", headers=headers)).json(), card.id
    )
    assert tile["checklist_total"] == 1

    assert (
        await client.delete(f"{API}/checklists/{checklist['id']}", headers=headers)
    ).status_code == 204
    full = (await client.get(f"{API}/cards/{card.id}", headers=headers)).json()
    assert full["checklists"] == []
    gone = await client.patch(
        f"{API}/checklists/{checklist['id']}", json={"title": "x"}, headers=headers
    )
    assert gone.status_code == 404
    history = (await client.get(f"{API}/cards/{card.id}/activity", headers=headers)).json()
    assert history["items"][0]["action"] == "checklist.deleted"


async def test_checklist_permissions(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, card: Card
) -> None:
    checklist = await make_checklist(client, card, team.headers["member"], "List", ["a"])
    item_url = f"{API}/checklist-items/{checklist['items'][0]['id']}"
    viewer = team.headers["viewer"]
    outsider = team.headers["outsider"]
    assert (
        await client.post(f"{API}/cards/{card.id}/checklists", json={}, headers=viewer)
    ).status_code == 403
    assert (await client.patch(item_url, json={"is_done": True}, headers=viewer)).status_code == 403
    assert (
        await client.patch(item_url, json={"is_done": True}, headers=outsider)
    ).status_code == 404
    assert (
        await client.delete(f"{API}/checklists/{checklist['id']}", headers=outsider)
    ).status_code == 404

    board.is_archived = True
    await db.flush()
    archived = await client.patch(item_url, json={"is_done": True}, headers=team.headers["member"])
    assert archived.status_code == 409
    assert archived.json()["error"]["code"] == "board_archived"


async def test_checklist_validation(client: AsyncClient, team: Team, card: Card) -> None:
    headers = team.headers["member"]
    checklist = await make_checklist(client, card, headers, "List", [])
    blank = await client.post(
        f"{API}/checklists/{checklist['id']}/items", json={"text": "   "}, headers=headers
    )
    assert blank.status_code == 422
    default_title = await client.post(f"{API}/cards/{card.id}/checklists", json={}, headers=headers)
    assert default_title.json()["checklists"][-1]["title"] == "Checklist"


# --- Notifications ----------------------------------------------------------------------------


async def test_notifications_are_private_paginated_and_readable(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card, published: list[DomainEvent]
) -> None:
    headers = team.headers["member"]
    # Five cards assigned to the admin, one to the viewer
    lst = await create_list(db, (await db.get(Board, card.board_id)), "More")
    cards = [card] + [await create_card(db, lst, f"Card {i}") for i in range(4)]
    for item in cards:
        await client.put(f"{API}/cards/{item.id}/members/{team.id('admin')}", headers=headers)
    await client.put(f"{API}/cards/{card.id}/members/{team.id('viewer')}", headers=headers)

    admin = team.headers["admin"]
    first = await client.get(f"{API}/notifications?limit=3", headers=admin)
    assert first.status_code == 200
    body = first.json()
    assert body["unread_count"] == 5
    assert len(body["items"]) == 3
    assert body["items"][0]["payload"]["card_title"] == "Card 3"
    assert body["items"][0]["actor"]["name"] == "Member"
    second = await client.get(
        f"{API}/notifications?limit=3&cursor={body['next_cursor']}", headers=admin
    )
    titles = [n["payload"]["card_title"] for n in body["items"] + second.json()["items"]]
    assert titles == ["Card 3", "Card 2", "Card 1", "Card 0", "Login page"]
    assert second.json()["next_cursor"] is None

    # Someone else's notification looks missing
    viewer_note = (await client.get(f"{API}/notifications", headers=team.headers["viewer"])).json()
    assert len(viewer_note["items"]) == 1
    foreign = await client.post(
        f"{API}/notifications/{viewer_note['items'][0]['id']}/read", headers=admin
    )
    assert foreign.status_code == 404

    published.clear()
    read = await client.post(f"{API}/notifications/{body['items'][0]['id']}/read", headers=admin)
    assert read.json()["is_read"] is True
    assert published[-1].type == "notification.read"
    assert published[-1].data["unread_count"] == 4
    unread = (await client.get(f"{API}/notifications?unread_only=true", headers=admin)).json()
    assert len(unread["items"]) == 4
    assert unread["unread_count"] == 4

    all_read = await client.post(f"{API}/notifications/read-all", headers=admin)
    assert all_read.json() == {"unread_count": 0}
    after = (await client.get(f"{API}/notifications", headers=admin)).json()
    assert after["unread_count"] == 0
    assert all(item["is_read"] for item in after["items"])
    # The viewer's notification is untouched
    viewer_after = (await client.get(f"{API}/notifications", headers=team.headers["viewer"])).json()
    assert viewer_after["unread_count"] == 1

    bad_cursor = await client.get(f"{API}/notifications?cursor=nope", headers=admin)
    assert bad_cursor.status_code == 400


async def test_added_to_workspace_and_board_notifications(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    newcomer, newcomer_headers = await user_with_headers(db, name="Newcomer")
    added = await client.post(
        f"{API}/workspaces/{team.workspace.id}/members",
        json={"email": newcomer.email, "role": "member"},
        headers=team.headers["admin"],
    )
    assert added.status_code in (200, 201), added.text

    other_ws = await create_workspace(db, team.users["owner"], "Other team")
    other_board = await create_board(db, other_ws, title="Roadmap")
    shared = await client.post(
        f"{API}/boards/{other_board.id}/members",
        json={"email": newcomer.email, "role": "viewer"},
        headers=team.headers["owner"],
    )
    assert shared.status_code == 201, shared.text

    items = (await client.get(f"{API}/notifications", headers=newcomer_headers)).json()["items"]
    assert [(n["type"], n["actor"]["name"]) for n in items] == [
        ("board.added", "Owner"),
        ("workspace.added", "Admin"),
    ]
    assert items[0]["payload"]["board_title"] == "Roadmap"
    assert items[1]["payload"]["workspace_name"] == team.workspace.name


async def test_joining_by_invitation_notifies_owners_and_admins(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    link = await client.post(
        f"{API}/workspaces/{team.workspace.id}/invitations",
        json={"role": "member"},
        headers=team.headers["admin"],
    )
    assert link.status_code == 201, link.text
    joiner, joiner_headers = await user_with_headers(db, name="Joiner")
    accepted = await client.post(
        f"{API}/invitations/{link.json()['token']}/accept", headers=joiner_headers
    )
    assert accepted.status_code == 200, accepted.text

    notes = list(
        await db.scalars(select(Notification).where(Notification.type == "workspace.joined"))
    )
    assert {note.user_id for note in notes} == {team.users["owner"].id, team.users["admin"].id}
    assert all(note.actor_id == joiner.id for note in notes)


async def test_notifications_require_sign_in(client: AsyncClient) -> None:
    assert (await client.get(f"{API}/notifications")).status_code == 401


# --- Board loading stays flat -----------------------------------------------------------------


async def test_board_detail_query_count_with_details(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    from tests.test_lists_cards import count_queries

    headers = team.headers["member"]
    lst = await create_list(db, board)
    label = await create_label(db, board)

    async def add_card(i: int) -> None:
        item = await create_card(db, lst, f"C{i}")
        await client.put(f"{API}/cards/{item.id}/labels/{label.id}", headers=headers)
        await client.put(f"{API}/cards/{item.id}/members/{team.id('admin')}", headers=headers)
        checklist = await make_checklist(client, item, headers, "Done", ["x"])
        assert checklist["items"]

    await add_card(0)
    engine = db.bind
    with count_queries(engine) as few:  # type: ignore[arg-type]
        await client.get(f"{API}/boards/{board.id}", headers=headers)
    for i in range(1, 6):
        await add_card(i)
    with count_queries(engine) as many:  # type: ignore[arg-type]
        response = await client.get(f"{API}/boards/{board.id}", headers=headers)
    assert len(many) == len(few)
    tiles = response.json()["lists"][0]["cards"]
    assert all(t["label_ids"] == [str(label.id)] for t in tiles)
    assert all(t["member_ids"] == [team.id("admin")] for t in tiles)
    assert all((t["checklist_done"], t["checklist_total"]) == (0, 1) for t in tiles)
