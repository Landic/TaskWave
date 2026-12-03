"""Lists, cards, moves, board loading and history (T07)."""

import random
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.events import DomainEvent
from app.models import Board, BoardList, Card
from app.services.ordering import MIN_GAP
from tests.factories import Team, build_team, create_board, create_card, create_list

API = "/api/v1"


@pytest.fixture
async def team(db: AsyncSession) -> Team:
    return await build_team(db)


@pytest.fixture
async def board(db: AsyncSession, team: Team) -> Board:
    return await create_board(db, team.workspace, team.users["owner"])


async def card_titles(
    client: AsyncClient, board: Board, headers: dict[str, str]
) -> list[list[str]]:
    response = await client.get(f"{API}/boards/{board.id}", headers=headers)
    assert response.status_code == 200, response.text
    return [[card["title"] for card in lst["cards"]] for lst in response.json()["lists"]]


# --- Lists ------------------------------------------------------------------------------------


async def test_create_lists_in_order_and_next_to_neighbors(
    client: AsyncClient, team: Team, board: Board, published: list[DomainEvent]
) -> None:
    headers = team.headers["member"]
    url = f"{API}/boards/{board.id}/lists"
    todo = (await client.post(url, json={"title": "To do"}, headers=headers)).json()
    done = (await client.post(url, json={"title": "Done"}, headers=headers)).json()
    doing = await client.post(
        url, json={"title": "Doing", "wip_limit": 3, "after_id": todo["id"]}, headers=headers
    )
    first = await client.post(
        url, json={"title": "Ideas", "before_id": todo["id"]}, headers=headers
    )

    assert doing.status_code == 201
    assert doing.json()["wip_limit"] == 3
    assert first.status_code == 201
    detail = (await client.get(f"{API}/boards/{board.id}", headers=headers)).json()
    assert [lst["title"] for lst in detail["lists"]] == ["Ideas", "To do", "Doing", "Done"]
    assert done["position"] > todo["position"]
    assert [e.type for e in published] == ["list.created"] * 4


async def test_list_anchor_must_be_on_the_board(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    other = await create_list(db, await create_board(db, team.workspace, title="Other"))

    response = await client.post(
        f"{API}/boards/{board.id}/lists",
        json={"title": "X", "after_id": str(other.id)},
        headers=team.headers["member"],
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_anchor"


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"title": "  "}, "title"),
        ({"title": "x" * 101}, "title"),
        ({"title": "A", "wip_limit": 0}, "wip_limit"),
    ],
)
async def test_list_validation(
    client: AsyncClient, team: Team, board: Board, payload: dict[str, Any], field: str
) -> None:
    response = await client.post(
        f"{API}/boards/{board.id}/lists", json=payload, headers=team.headers["member"]
    )

    assert response.status_code == 422
    assert field in str(response.json()["error"]["details"])


async def test_update_list_rename_wip_archive_and_move(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    headers = team.headers["member"]
    a = await create_list(db, board, "A")
    await create_list(db, board, "B")
    c = await create_list(db, board, "C")
    await create_card(db, c, "In C")

    renamed = await client.patch(
        f"{API}/lists/{a.id}", json={"title": "Backlog", "wip_limit": 5}, headers=headers
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Backlog"
    assert renamed.json()["wip_limit"] == 5
    # null removes the limit, an omitted field stays
    cleared = await client.patch(f"{API}/lists/{a.id}", json={"wip_limit": None}, headers=headers)
    assert cleared.json()["wip_limit"] is None
    assert cleared.json()["title"] == "Backlog"

    moved = await client.patch(
        f"{API}/lists/{c.id}", json={"before_id": str(a.id)}, headers=headers
    )
    assert moved.status_code == 200
    to_end = await client.patch(f"{API}/lists/{a.id}", json={"after_id": None}, headers=headers)
    assert to_end.status_code == 200
    detail = (await client.get(f"{API}/boards/{board.id}", headers=headers)).json()
    assert [lst["title"] for lst in detail["lists"]] == ["C", "B", "Backlog"]
    assert detail["cards_count"] == 1

    archived = await client.patch(
        f"{API}/lists/{c.id}", json={"is_archived": True}, headers=headers
    )
    assert archived.json()["is_archived"] is True
    detail = (await client.get(f"{API}/boards/{board.id}", headers=headers)).json()
    assert [lst["title"] for lst in detail["lists"]] == ["B", "Backlog"]
    assert detail["cards_count"] == 0
    archive = (await client.get(f"{API}/boards/{board.id}/archive", headers=headers)).json()
    assert [lst["title"] for lst in archive["lists"]] == ["C"]

    activity = (await client.get(f"{API}/boards/{board.id}/activity", headers=headers)).json()
    assert [item["action"] for item in activity["items"]] == [
        "list.archived",
        "list.moved",
        "list.moved",
        "list.wip_limit_changed",
        "list.wip_limit_changed",
        "list.renamed",
    ]
    assert activity["items"][-1]["payload"] == {"from": "A", "to": "Backlog"}
    assert activity["items"][0]["user"]["name"] == "Member"


async def test_delete_list_removes_its_cards(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    board_list = await create_list(db, board)
    card = await create_card(db, board_list)

    response = await client.delete(f"{API}/lists/{board_list.id}", headers=team.headers["member"])

    assert response.status_code == 204
    assert await db.get(Card, card.id, populate_existing=True) is None
    activity = (
        await client.get(f"{API}/boards/{board.id}/activity", headers=team.headers["member"])
    ).json()
    assert activity["items"][0]["payload"] == {"list": "To do", "cards": 1}


# --- Permissions ------------------------------------------------------------------------------


async def test_viewers_and_outsiders_cannot_change_content(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    board_list = await create_list(db, board)
    card = await create_card(db, board_list)
    requests = [
        ("POST", f"{API}/boards/{board.id}/lists", {"title": "X"}),
        ("PATCH", f"{API}/lists/{board_list.id}", {"title": "X"}),
        ("DELETE", f"{API}/lists/{board_list.id}", None),
        ("POST", f"{API}/lists/{board_list.id}/cards", {"title": "X"}),
        ("PATCH", f"{API}/cards/{card.id}", {"title": "X"}),
        ("POST", f"{API}/cards/{card.id}/move", {"list_id": str(board_list.id)}),
        ("DELETE", f"{API}/cards/{card.id}", None),
    ]
    for method, url, body in requests:
        viewer = await client.request(method, url, json=body, headers=team.headers["viewer"])
        outsider = await client.request(method, url, json=body, headers=team.headers["outsider"])
        assert viewer.status_code == 403, (method, url)
        assert outsider.status_code == 404, (method, url)

    # Viewers can still read
    assert (
        await client.get(f"{API}/cards/{card.id}", headers=team.headers["viewer"])
    ).status_code == 200
    outsider_read = await client.get(f"{API}/cards/{card.id}", headers=team.headers["outsider"])
    assert outsider_read.json()["error"]["code"] == "card_not_found"


async def test_public_board_is_readable_anonymously(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    board = await create_board(db, team.workspace, is_public=True)
    board_list = await create_list(db, board)
    card = await create_card(db, board_list, "Visible")

    detail = await client.get(f"{API}/boards/{board.id}")
    assert detail.status_code == 200
    assert detail.json()["lists"][0]["cards"][0]["title"] == "Visible"
    assert (await client.get(f"{API}/cards/{card.id}")).status_code == 200
    assert (await client.get(f"{API}/cards/{card.id}/activity")).status_code == 200
    # Writing needs an account
    response = await client.patch(f"{API}/cards/{card.id}", json={"title": "Hacked"})
    assert response.status_code == 401


async def test_private_card_is_hidden_from_anonymous_visitors(
    client: AsyncClient, db: AsyncSession, board: Board
) -> None:
    card = await create_card(db, await create_list(db, board))

    response = await client.get(f"{API}/cards/{card.id}")

    assert response.status_code == 404


async def test_archived_board_is_read_only(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    board = await create_board(db, team.workspace, is_archived=True)
    board_list = await create_list(db, board)

    response = await client.post(
        f"{API}/lists/{board_list.id}/cards", json={"title": "X"}, headers=team.headers["owner"]
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "board_archived"
    assert (
        await client.get(f"{API}/boards/{board.id}", headers=team.headers["owner"])
    ).status_code == 200


# --- Cards ------------------------------------------------------------------------------------


async def test_create_and_edit_a_card(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, published: list[DomainEvent]
) -> None:
    headers = team.headers["member"]
    board_list = await create_list(db, board)

    created = await client.post(
        f"{API}/lists/{board_list.id}/cards",
        json={
            "title": "  Card modal  ",
            "description": "**Markdown**",
            "due_date": "2026-12-12T18:00:00+03:00",
            "priority": "high",
            "cover_color": "#2B4FCF",
        },
        headers={**headers, "X-Client-Mutation-Id": "m-1"},
    )
    assert created.status_code == 201, created.text
    card = created.json()
    assert card["title"] == "Card modal"
    assert card["due_date"] == "2026-12-12T15:00:00Z"
    assert card["priority"] == "high"
    assert card["created_by"] == team.id("member")
    assert published[-1].type == "card.created"
    assert published[-1].client_mutation_id == "m-1"

    # Omitted fields stay, null clears due date, priority and cover
    edited = await client.patch(
        f"{API}/cards/{card['id']}",
        json={"title": "Card modal v2", "due_date": None, "priority": None, "cover_color": None},
        headers=headers,
    )
    assert edited.status_code == 200
    body = edited.json()
    assert (
        body["title"],
        body["description"],
        body["due_date"],
        body["priority"],
        body["cover_color"],
    ) == (
        "Card modal v2",
        "**Markdown**",
        None,
        None,
        None,
    )
    history = (await client.get(f"{API}/cards/{card['id']}/activity", headers=headers)).json()
    assert [item["action"] for item in history["items"]] == ["card.updated", "card.created"]
    changes = history["items"][0]["payload"]["changes"]
    assert changes["title"] == {"from": "Card modal", "to": "Card modal v2"}
    assert changes["priority"] == {"from": "high", "to": None}

    preview = (await client.get(f"{API}/boards/{board.id}", headers=headers)).json()["lists"][0][
        "cards"
    ][0]
    assert preview["has_description"] is True


@pytest.mark.parametrize(
    "payload",
    [
        {"title": ""},
        {"title": "x" * 301},
        {"title": "A", "due_date": "2026-12-12T18:00:00"},
        {"title": "A", "priority": "urgent"},
        {"title": "A", "cover_color": "blue"},
        {"title": "A", "description": "x" * 20001},
    ],
)
async def test_card_validation(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, payload: dict[str, Any]
) -> None:
    board_list = await create_list(db, board)

    response = await client.post(
        f"{API}/lists/{board_list.id}/cards", json=payload, headers=team.headers["member"]
    )

    assert response.status_code == 422


async def test_archive_restore_and_delete_a_card(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    headers = team.headers["member"]
    board_list = await create_list(db, board, "Doing")
    card = await create_card(db, board_list, "Old task")

    archived = await client.patch(
        f"{API}/cards/{card.id}", json={"is_archived": True}, headers=headers
    )
    assert archived.json()["archived_at"] is not None
    assert await card_titles(client, board, headers) == [[]]
    archive = (await client.get(f"{API}/boards/{board.id}/archive", headers=headers)).json()
    assert [(c["title"], c["list_title"]) for c in archive["cards"]] == [("Old task", "Doing")]

    restored = await client.patch(
        f"{API}/cards/{card.id}", json={"is_archived": False}, headers=headers
    )
    assert restored.json()["archived_at"] is None
    assert await card_titles(client, board, headers) == [["Old task"]]

    deleted = await client.delete(f"{API}/cards/{card.id}", headers=headers)
    assert deleted.status_code == 204
    assert (await client.get(f"{API}/cards/{card.id}", headers=headers)).status_code == 404
    activity = (await client.get(f"{API}/boards/{board.id}/activity", headers=headers)).json()
    assert [item["action"] for item in activity["items"]] == [
        "card.deleted",
        "card.restored",
        "card.archived",
    ]


async def test_cannot_add_cards_to_an_archived_list(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    board_list = await create_list(db, board)
    board_list.is_archived = True
    await db.flush()

    response = await client.post(
        f"{API}/lists/{board_list.id}/cards", json={"title": "X"}, headers=team.headers["member"]
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "list_archived"


# --- Moves ------------------------------------------------------------------------------------


async def test_move_within_and_between_lists(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, published: list[DomainEvent]
) -> None:
    headers = team.headers["member"]
    todo = await create_list(db, board, "To do")
    review = await create_list(db, board, "Review")
    a = await create_card(db, todo, "A")
    b = await create_card(db, todo, "B")
    c = await create_card(db, todo, "C")
    x = await create_card(db, review, "X")

    # C to the top of its list
    response = await client.post(
        f"{API}/cards/{c.id}/move",
        json={"list_id": str(todo.id), "before_id": str(a.id)},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json()["renumbered"] == []
    # A after X in Review
    response = await client.post(
        f"{API}/cards/{a.id}/move",
        json={"list_id": str(review.id), "after_id": str(x.id)},
        headers=headers,
    )
    assert response.json()["card"]["list_id"] == str(review.id)
    # B to the end of Review
    await client.post(f"{API}/cards/{b.id}/move", json={"list_id": str(review.id)}, headers=headers)

    assert await card_titles(client, board, headers) == [["C"], ["X", "A", "B"]]
    moved = [e for e in published if e.type == "card.moved"]
    assert len(moved) == 3
    assert moved[1].data["from_list_id"] == str(todo.id)
    assert moved[1].data["to_list_id"] == str(review.id)
    # Only moves to another list go into the history
    history = (await client.get(f"{API}/cards/{a.id}/activity", headers=headers)).json()
    assert [(i["action"], i["payload"]) for i in history["items"]] == [
        ("card.moved", {"card": "A", "from": "To do", "to": "Review"})
    ]


async def test_move_rejects_bad_targets(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    headers = team.headers["member"]
    todo = await create_list(db, board)
    other_list = await create_list(db, board, "Other")
    card = await create_card(db, todo)
    neighbor = await create_card(db, other_list)
    foreign_list = await create_list(db, await create_board(db, team.workspace, title="Foreign"))
    archived_list = await create_list(db, board, "Archived")
    archived_list.is_archived = True
    await db.flush()

    cases = [
        ({"list_id": str(foreign_list.id)}, 404, "list_not_found"),
        ({"list_id": str(uuid.uuid4())}, 404, "list_not_found"),
        ({"list_id": str(archived_list.id)}, 409, "list_archived"),
        ({"list_id": str(todo.id), "after_id": str(card.id)}, 400, "invalid_anchor"),
        # The neighbor must be in the target list
        ({"list_id": str(todo.id), "after_id": str(neighbor.id)}, 400, "invalid_anchor"),
    ]
    for payload, status_code, code in cases:
        response = await client.post(f"{API}/cards/{card.id}/move", json=payload, headers=headers)
        assert response.status_code == status_code, payload
        assert response.json()["error"]["code"] == code


async def test_move_renumbers_when_positions_are_too_close(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    headers = team.headers["member"]
    board_list = await create_list(db, board)
    a = await create_card(db, board_list, "A", position=1.0)
    b = await create_card(db, board_list, "B", position=1.0 + MIN_GAP)
    c = await create_card(db, board_list, "C", position=5.0)

    response = await client.post(
        f"{API}/cards/{c.id}/move",
        json={"list_id": str(board_list.id), "after_id": str(a.id)},
        headers=headers,
    )

    assert response.status_code == 200
    renumbered = {item["id"]: item["position"] for item in response.json()["renumbered"]}
    assert set(renumbered) == {str(a.id), str(b.id)}
    assert await card_titles(client, board, headers) == [["A", "C", "B"]]


async def test_random_moves_keep_the_expected_order(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    """The server order after many random moves matches a simple in-memory model."""
    headers = team.headers["member"]
    rng = random.Random(7)
    lists = [await create_list(db, board, f"L{i}") for i in range(3)]
    model: dict[uuid.UUID, list[uuid.UUID]] = {lst.id: [] for lst in lists}
    titles: dict[uuid.UUID, str] = {}
    for i in range(12):
        target = lists[i % 3]
        card = await create_card(db, target, f"C{i}")
        model[target.id].append(card.id)
        titles[card.id] = card.title

    for _ in range(60):
        card_id = rng.choice(list(titles))
        source = next(list_id for list_id, ids in model.items() if card_id in ids)
        model[source].remove(card_id)
        target_id = rng.choice(lists).id
        siblings = model[target_id]
        index = rng.randint(0, len(siblings))
        payload: dict[str, str] = {"list_id": str(target_id)}
        if index > 0 and rng.random() < 0.5:
            payload["after_id"] = str(siblings[index - 1])
        elif index < len(siblings):
            payload["before_id"] = str(siblings[index])
        else:
            index = len(siblings)
        siblings.insert(index, card_id)
        response = await client.post(f"{API}/cards/{card_id}/move", json=payload, headers=headers)
        assert response.status_code == 200, response.text

    expected = [[titles[card_id] for card_id in model[lst.id]] for lst in lists]
    assert await card_titles(client, board, headers) == expected


# --- Board loading ----------------------------------------------------------------------------


@contextmanager
def count_queries(engine: AsyncEngine) -> Iterator[list[str]]:
    statements: list[str] = []

    def before(_conn: Any, _cursor: Any, statement: str, *_args: Any) -> None:
        statements.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", before)
    try:
        yield statements
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", before)


async def _fill(db: AsyncSession, board: Board, lists: int, cards_per_list: int) -> None:
    for i in range(lists):
        board_list = BoardList(board_id=board.id, title=f"List {i}", position=1024.0 * (i + 1))
        db.add(board_list)
        await db.flush()
        db.add_all(
            Card(
                list_id=board_list.id,
                board_id=board.id,
                title=f"Card {i}.{j}",
                position=1024.0 * (j + 1),
            )
            for j in range(cards_per_list)
        )
    await db.flush()


async def test_board_detail_query_count_does_not_depend_on_cards(
    client: AsyncClient, db: AsyncSession, engine: AsyncEngine, team: Team
) -> None:
    small = await create_board(db, team.workspace, title="Small")
    large = await create_board(db, team.workspace, title="Large")
    await _fill(db, small, lists=2, cards_per_list=2)
    await _fill(db, large, lists=5, cards_per_list=100)
    headers = team.headers["member"]

    with count_queries(engine) as small_queries:
        response = await client.get(f"{API}/boards/{small.id}", headers=headers)
    assert response.status_code == 200
    started = time.perf_counter()
    with count_queries(engine) as large_queries:
        response = await client.get(f"{API}/boards/{large.id}", headers=headers)
    elapsed = time.perf_counter() - started

    assert response.status_code == 200
    body = response.json()
    assert sum(len(lst["cards"]) for lst in body["lists"]) == 500
    assert body["cards_count"] == 500
    assert len(large_queries) == len(small_queries)
    assert elapsed < 0.3, f"500 cards took {elapsed:.3f}s"


async def test_board_detail_lists_people_with_their_strongest_role(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    # The viewer is also an admin of this board
    response = await client.post(
        f"{API}/boards/{board.id}/members",
        json={"email": team.users["viewer"].email, "role": "admin"},
        headers=team.headers["owner"],
    )
    assert response.status_code in (200, 201), response.text

    detail = (await client.get(f"{API}/boards/{board.id}", headers=team.headers["member"])).json()

    roles = {person["user"]["name"]: person["role"] for person in detail["members"]}
    assert roles == {"Owner": "owner", "Admin": "admin", "Viewer": "admin", "Member": "member"}


async def test_board_tiles_show_card_counts(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    board_list = await create_list(db, board)
    await create_card(db, board_list)
    await create_card(db, board_list)
    await create_card(db, board_list, is_archived=True)

    response = await client.get(
        f"{API}/workspaces/{team.workspace.id}/boards", headers=team.headers["member"]
    )

    assert response.json()[0]["cards_count"] == 2


# --- History ----------------------------------------------------------------------------------


async def test_activity_pagination(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board
) -> None:
    headers = team.headers["member"]
    board_list = await create_list(db, board)
    for i in range(5):
        response = await client.post(
            f"{API}/lists/{board_list.id}/cards", json={"title": f"Card {i}"}, headers=headers
        )
        assert response.status_code == 201

    url = f"{API}/boards/{board.id}/activity"
    first = (await client.get(url, params={"limit": 2}, headers=headers)).json()
    second = (
        await client.get(url, params={"limit": 2, "cursor": first["next_cursor"]}, headers=headers)
    ).json()
    third = (
        await client.get(url, params={"limit": 2, "cursor": second["next_cursor"]}, headers=headers)
    ).json()

    names = [item["payload"]["card"] for page in (first, second, third) for item in page["items"]]
    assert names == ["Card 4", "Card 3", "Card 2", "Card 1", "Card 0"]
    assert third["next_cursor"] is None

    bad = await client.get(url, params={"cursor": "not-a-cursor"}, headers=headers)
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "invalid_cursor"
