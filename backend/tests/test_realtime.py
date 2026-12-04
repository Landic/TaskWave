"""Realtime: Redis pub/sub between instances, board and user sockets, presence (T13)."""

import asyncio
import json
import os
import time
from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from httpx_ws import AsyncWebSocketSession, WebSocketDisconnect, aconnect_ws
from httpx_ws.transport import ASGIWebSocketTransport
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.db import get_db, get_session_factory
from app.core.events import DomainEvent, publish_committed, set_publisher
from app.core.jobs import enqueue_committed
from app.core.redis import get_redis
from app.main import create_app
from app.models import Board, Role
from app.realtime import presence
from app.realtime.broker import RedisPublisher, envelope
from app.realtime.hub import Hub, get_hub
from app.realtime.socket import CloseCode, Socket
from app.storage.cleanup import delete_committed_files
from tests.factories import Team, build_team, create_board, create_card, create_list

API = "/api/v1"
WAIT = 5.0

Connect = Callable[..., AbstractAsyncContextManager[AsyncWebSocketSession]]


@pytest.fixture
async def team(db: AsyncSession) -> Team:
    return await build_team(db)


@pytest.fixture
async def board(db: AsyncSession, team: Team) -> Board:
    return await create_board(db, team.workspace, team.users["owner"])


@pytest.fixture
async def instances(
    db: AsyncSession, redis: Redis
) -> AsyncIterator[Callable[[], tuple[FastAPI, Hub]]]:
    """Factory of app instances: each has its own hub and Redis connections, like a replica."""
    # The test session is shared; sockets and requests take turns using it
    lock = asyncio.Lock()
    hubs: list[tuple[Hub, Redis]] = []

    @asynccontextmanager
    async def sessions() -> AsyncIterator[AsyncSession]:
        async with lock:
            yield db

    async def get_db_locked() -> AsyncIterator[AsyncSession]:
        async with lock:
            yield db
            await publish_committed(db)
            await enqueue_committed(db)
            await delete_committed_files(db)

    def make() -> tuple[FastAPI, Hub]:
        client = Redis.from_url(os.environ["TEST_REDIS_URL"], decode_responses=True)
        hub = Hub(client, retry_delay=0.05)
        hubs.append((hub, client))
        application = create_app()
        application.dependency_overrides[get_db] = get_db_locked
        application.dependency_overrides[get_session_factory] = lambda: sessions
        application.dependency_overrides[get_redis] = lambda: redis
        application.dependency_overrides[get_hub] = lambda: hub
        return application, hub

    set_publisher(RedisPublisher(lambda: redis))
    yield make
    set_publisher(None)
    for hub, client in hubs:
        await hub.close()
        await client.aclose()


@pytest.fixture
def app1(instances: Callable[[], tuple[FastAPI, Hub]]) -> FastAPI:
    """Instance #1: REST requests and sockets."""
    return instances()[0]


def client_for(application: FastAPI) -> AsyncClient:
    # Entered inside the test: the transport's task group must start and end in one task
    return AsyncClient(transport=ASGIWebSocketTransport(app=application), base_url="http://test")


def connector(client: AsyncClient) -> Connect:
    @asynccontextmanager
    async def connect(
        path: str, token: str | None = None, *, auth: bool = True
    ) -> AsyncIterator[AsyncWebSocketSession]:
        async with aconnect_ws(path, client, keepalive_ping_interval_seconds=None) as ws:
            if auth:
                await ws.send_json({"type": "auth", "token": token})
            yield ws

    return connect


def token_of(headers: dict[str, str]) -> str:
    return headers["Authorization"].removeprefix("Bearer ")


async def next_message(ws: AsyncWebSocketSession, type_: str) -> dict[str, Any]:
    """The next message of the type (others, like presence updates, are skipped)."""
    deadline = time.monotonic() + WAIT
    while True:
        message: dict[str, Any] = await ws.receive_json(timeout=deadline - time.monotonic())
        if message["type"] == type_:
            return message


async def closed_with(ws: AsyncWebSocketSession) -> int:
    deadline = time.monotonic() + WAIT
    try:
        while True:
            await ws.receive_json(timeout=deadline - time.monotonic())
    except WebSocketDisconnect as closed:
        return closed.code


def names(message: dict[str, Any]) -> list[str]:
    return [user["name"] for user in message["data"]["users"]]


# --- Events --------------------------------------------------------------------------------------


async def test_two_clients_get_events_with_actor_and_mutation_id(
    app1: FastAPI, db: AsyncSession, team: Team, board: Board
) -> None:
    async with client_for(app1) as http:
        board_list = await create_list(db, board)
        connect = connector(http)
        path = f"/ws/boards/{board.id}"
        async with (
            connect(path, token_of(team.headers["owner"])) as owner_ws,
            connect(path, token_of(team.headers["viewer"])) as viewer_ws,
        ):
            await next_message(owner_ws, "ready")
            await next_message(viewer_ws, "ready")

            created = await http.post(
                f"{API}/lists/{board_list.id}/cards",
                json={"title": "Realtime"},
                headers={**team.headers["owner"], "X-Client-Mutation-Id": "m-1"},
            )
            assert created.status_code == 201, created.text

            for ws in (owner_ws, viewer_ws):
                event = await next_message(ws, "card.created")
                assert event["board_id"] == str(board.id)
                assert event["actor"] == {"id": team.id("owner"), "name": "Owner"}
                assert event["client_mutation_id"] == "m-1"
                assert event["data"]["card"]["title"] == "Realtime"


async def test_event_crosses_instances(
    instances: Callable[[], tuple[FastAPI, Hub]],
    app1: FastAPI,
    db: AsyncSession,
    team: Team,
    board: Board,
) -> None:
    """Client B is connected to instance #2; client A changes the board through instance #1."""
    async with client_for(app1) as http:
        first = await create_list(db, board, "To do")
        second = await create_list(db, board, "Done")
        card = await create_card(db, first, "Move me")
        other, other_hub = instances()

        async with (
            AsyncClient(
                transport=ASGIWebSocketTransport(app=other), base_url="http://test"
            ) as client_b,
            connector(client_b)(f"/ws/boards/{board.id}", token_of(team.headers["member"])) as ws,
        ):
            await next_message(ws, "ready")
            assert f"board:{board.id}" in other_hub.channels

            moved = await http.post(
                f"{API}/cards/{card.id}/move",
                json={"list_id": str(second.id)},
                headers=team.headers["owner"],
            )
            assert moved.status_code == 200, moved.text

            event = await next_message(ws, "card.moved")
            assert event["data"]["card_id"] == str(card.id)
            assert event["data"]["to_list_id"] == str(second.id)
        # The instance drops the channel when its last socket leaves
        assert other_hub.channels == set()


async def test_anonymous_visitor_of_public_board(
    app1: FastAPI, db: AsyncSession, team: Team
) -> None:
    async with client_for(app1) as http:
        public = await create_board(db, team.workspace, title="Open", is_public=True)
        board_list = await create_list(db, public)
        async with connector(http)(f"/ws/boards/{public.id}", None) as ws:
            ready = await next_message(ws, "ready")
            assert ready["data"] == {"users": []}
            response = await http.patch(
                f"{API}/lists/{board_list.id}",
                json={"title": "Renamed"},
                headers=team.headers["owner"],
            )
            assert response.status_code == 200
            event = await next_message(ws, "list.updated")
            assert event["data"]["list"]["title"] == "Renamed"


# --- Authentication and access -------------------------------------------------------------------


@pytest.fixture
def quick_timeouts(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "ws_auth_timeout_seconds", 0.3)
    monkeypatch.setattr(settings, "ws_idle_timeout_seconds", 0.5)


@pytest.mark.usefixtures("quick_timeouts")
async def test_socket_without_token_is_closed_with_4401(
    app1: FastAPI, team: Team, board: Board
) -> None:
    async with client_for(app1) as http:
        connect = connector(http)
        path = f"/ws/boards/{board.id}"
        # Nothing sent within the auth timeout
        async with connect(path, auth=False) as ws:
            assert await closed_with(ws) == CloseCode.UNAUTHORIZED
        # A visitor on a private board
        async with connect(path, None) as ws:
            assert await closed_with(ws) == CloseCode.UNAUTHORIZED
        # A broken token
        async with connect(path, "not-a-token") as ws:
            assert await closed_with(ws) == CloseCode.UNAUTHORIZED
        # Something else first
        async with connect(path, auth=False) as ws:
            await ws.send_json({"type": "ping"})
            assert await closed_with(ws) == CloseCode.UNAUTHORIZED
        # The user socket needs a token too
        async with connect("/ws/me", None) as ws:
            assert await closed_with(ws) == CloseCode.UNAUTHORIZED


async def test_bad_messages_and_unknown_board(app1: FastAPI, team: Team, board: Board) -> None:
    async with client_for(app1) as http:
        connect = connector(http)
        async with connect(f"/ws/boards/{board.id}", token_of(team.headers["outsider"])) as ws:
            assert await closed_with(ws) == CloseCode.NOT_FOUND
        async with connect(f"/ws/boards/{board.id}", auth=False) as ws:
            await ws.send_text("not json")
            assert await closed_with(ws) == CloseCode.BAD_MESSAGE
        async with connect(f"/ws/boards/{board.id}", auth=False) as ws:
            await ws.send_text(json.dumps({"type": "auth", "token": "x" * 5000}))
            assert await closed_with(ws) == CloseCode.BAD_MESSAGE


async def test_foreign_origin_is_refused(app1: FastAPI, team: Team, board: Board) -> None:
    async with (
        client_for(app1) as http,
        aconnect_ws(
            f"/ws/boards/{board.id}",
            http,
            headers={"Origin": "https://evil.example"},
            keepalive_ping_interval_seconds=None,
        ) as ws,
    ):
        await ws.send_json({"type": "auth", "token": token_of(team.headers["owner"])})
        assert await closed_with(ws) == CloseCode.FORBIDDEN


@pytest.mark.usefixtures("quick_timeouts")
async def test_ping_pong_and_idle_timeout(app1: FastAPI, team: Team, board: Board) -> None:
    token = token_of(team.headers["owner"])
    async with client_for(app1) as http, connector(http)(f"/ws/boards/{board.id}", token) as ws:
        await next_message(ws, "ready")
        await ws.send_json({"type": "ping"})
        await next_message(ws, "pong")
        # No ping for longer than the idle timeout
        assert await closed_with(ws) == CloseCode.IDLE


async def test_removed_member_is_disconnected(app1: FastAPI, team: Team, board: Board) -> None:
    async with (
        client_for(app1) as http,
        connector(http)(f"/ws/boards/{board.id}", token_of(team.headers["viewer"])) as ws,
    ):
        await next_message(ws, "ready")
        removed = await http.delete(
            f"{API}/workspaces/{team.workspace.id}/members/{team.id('viewer')}",
            headers=team.headers["owner"],
        )
        assert removed.status_code == 204, removed.text
        event = await next_message(ws, "member.removed")
        assert event["data"] == {"user_id": team.id("viewer")}
        assert await closed_with(ws) == CloseCode.FORBIDDEN


async def test_visitors_are_dropped_when_board_turns_private(
    app1: FastAPI, db: AsyncSession, team: Team
) -> None:
    async with client_for(app1) as http:
        public = await create_board(db, team.workspace, title="Open", is_public=True)
        async with connector(http)(f"/ws/boards/{public.id}", None) as ws:
            await next_message(ws, "ready")
            response = await http.patch(
                f"{API}/boards/{public.id}",
                json={"is_public": False},
                headers=team.headers["owner"],
            )
            assert response.status_code == 200, response.text
            event = await next_message(ws, "board.updated")
            assert event["data"]["board"]["is_public"] is False
            assert await closed_with(ws) == CloseCode.FORBIDDEN


async def test_deleted_board_closes_sockets(app1: FastAPI, team: Team, board: Board) -> None:
    async with (
        client_for(app1) as http,
        connector(http)(f"/ws/boards/{board.id}", token_of(team.headers["member"])) as ws,
    ):
        await next_message(ws, "ready")
        response = await http.delete(f"{API}/boards/{board.id}", headers=team.headers["owner"])
        assert response.status_code == 204, response.text
        await next_message(ws, "board.deleted")
        assert await closed_with(ws) == CloseCode.NOT_FOUND


async def test_membership_events(app1: FastAPI, db: AsyncSession, team: Team) -> None:
    async with client_for(app1) as http:
        board = await create_board(db, team.workspace)
        async with connector(http)(f"/ws/boards/{board.id}", token_of(team.headers["owner"])) as ws:
            await next_message(ws, "ready")
            changed = await http.patch(
                f"{API}/workspaces/{team.workspace.id}/members/{team.id('member')}",
                json={"role": Role.ADMIN.value},
                headers=team.headers["owner"],
            )
            assert changed.status_code == 200, changed.text
            event = await next_message(ws, "member.updated")
            assert event["data"] == {"user_id": team.id("member"), "role": "admin"}

            added = await http.post(
                f"{API}/boards/{board.id}/members",
                json={"email": team.users["outsider"].email, "role": "viewer"},
                headers=team.headers["owner"],
            )
            assert added.status_code == 201, added.text
            joined = await next_message(ws, "member.joined")
            assert joined["data"]["user"]["id"] == team.id("outsider")
            assert joined["data"]["role"] == "viewer"


# --- Presence ------------------------------------------------------------------------------------


async def test_presence_join_and_leave(app1: FastAPI, team: Team, board: Board) -> None:
    async with client_for(app1) as http:
        connect = connector(http)
        path = f"/ws/boards/{board.id}"
        async with connect(path, token_of(team.headers["owner"])) as owner_ws:
            ready = await next_message(owner_ws, "ready")
            assert names(ready) == ["Owner"]

            async with connect(path, token_of(team.headers["member"])) as member_ws:
                ready = await next_message(member_ws, "ready")
                assert names(ready) == ["Member", "Owner"]
                update = await next_message(owner_ws, "presence.update")
                while names(update) != ["Member", "Owner"]:
                    update = await next_message(owner_ws, "presence.update")

                listed = await http.get(
                    f"{API}/boards/{board.id}/presence", headers=team.headers["admin"]
                )
                assert [user["name"] for user in listed.json()["users"]] == ["Member", "Owner"]
                boards = await http.get(
                    f"{API}/workspaces/{team.workspace.id}/boards", headers=team.headers["admin"]
                )
                assert [item["online_count"] for item in boards.json()] == [2]

            # The member closed the board: everyone else learns at once
            update = await next_message(owner_ws, "presence.update")
            assert names(update) == ["Owner"]


async def test_two_tabs_of_one_user_count_once(
    app1: FastAPI, redis: Redis, team: Team, board: Board
) -> None:
    async with client_for(app1) as http:
        connect = connector(http)
        path = f"/ws/boards/{board.id}"
        token = token_of(team.headers["owner"])
        async with connect(path, token) as first, connect(path, token) as second:
            await next_message(first, "ready")
            ready = await next_message(second, "ready")
            assert names(ready) == ["Owner"]
            assert len(await redis.hgetall(presence.presence_key(board.id))) == 2
        # The server cleans up right after the sockets close
        for _ in range(int(WAIT / 0.02)):
            if not await presence.online(redis, board.id):
                break
            await asyncio.sleep(0.02)
        assert await presence.online(redis, board.id) == []


async def test_stale_presence_is_dropped(redis: Redis, team: Team, board: Board) -> None:
    """A socket of a crashed instance never says goodbye: its entry expires by age."""
    owner, member = team.users["owner"], team.users["member"]
    await presence.touch(redis, board.id, "live", owner)
    await presence.touch(redis, board.id, "dead", member)
    key = presence.presence_key(board.id)
    stale = json.loads(await redis.hget(key, "dead") or "{}")
    stale["ts"] -= get_settings().presence_ttl_seconds + 1
    await redis.hset(key, "dead", json.dumps(stale))
    assert 0 < await redis.ttl(key) <= get_settings().presence_ttl_seconds

    assert [user.name for user in await presence.online(redis, board.id)] == ["Owner"]
    assert await redis.hkeys(key) == ["live"]
    assert await presence.online_counts(redis, [board.id]) == {board.id: 1}


# --- User socket ---------------------------------------------------------------------------------


async def test_user_socket_gets_notifications(
    app1: FastAPI, db: AsyncSession, team: Team, board: Board
) -> None:
    async with client_for(app1) as http:
        card = await create_card(db, await create_list(db, board))
        async with connector(http)("/ws/me", token_of(team.headers["member"])) as ws:
            ready = await next_message(ws, "ready")
            assert ready["data"] == {"unread_count": 0}
            assigned = await http.put(
                f"{API}/cards/{card.id}/members/{team.id('member')}", headers=team.headers["owner"]
            )
            assert assigned.status_code == 200, assigned.text
            event = await next_message(ws, "notification.created")
            assert event["data"]["notification"]["type"] == "card.assigned"
            assert event["actor"]["name"] == "Owner"


# --- Hub -----------------------------------------------------------------------------------------


class Collector:
    def __init__(self) -> None:
        self.messages: asyncio.Queue[str] = asyncio.Queue()

    def deliver(self, message: str) -> None:
        self.messages.put_nowait(message)


async def test_hub_resubscribes_after_connection_loss(redis: Redis) -> None:
    client = Redis.from_url(os.environ["TEST_REDIS_URL"], decode_responses=True)
    hub = Hub(client, retry_delay=0.05)
    collector = Collector()
    try:
        await hub.subscribe("board:test", collector)
        await redis.publish("board:test", "one")
        assert await asyncio.wait_for(collector.messages.get(), WAIT) == "one"

        killed = await redis.client_kill_filter(_type="pubsub")
        assert killed >= 1
        # Published until the hub is subscribed again
        deadline = time.monotonic() + WAIT
        while collector.messages.empty() and time.monotonic() < deadline:
            await redis.publish("board:test", "two")
            await asyncio.sleep(0.05)
        assert await asyncio.wait_for(collector.messages.get(), WAIT) == "two"
    finally:
        await hub.close()
        await client.aclose()


async def test_hub_subscribes_only_needed_channels(redis: Redis) -> None:
    client = Redis.from_url(os.environ["TEST_REDIS_URL"], decode_responses=True)
    hub = Hub(client)
    first, second = Collector(), Collector()
    try:
        await hub.subscribe("board:a", first)
        await hub.subscribe("board:a", second)
        await hub.subscribe("board:b", first)
        assert hub.channels == {"board:a", "board:b"}
        await hub.unsubscribe("board:a", first)
        assert hub.channels == {"board:a", "board:b"}
        await hub.unsubscribe("board:a", second)
        await hub.unsubscribe("board:b", first)
        assert hub.channels == set()
        assert await redis.pubsub_numsub("board:a", "board:b") == [("board:a", 0), ("board:b", 0)]
    finally:
        await hub.close()
        await client.aclose()


async def test_slow_client_is_closed() -> None:
    socket = Socket(websocket=None, queue_size=2)  # type: ignore[arg-type]
    for index in range(3):
        socket.deliver(str(index))
    assert socket._closed.done()
    assert socket._closed.result().code == CloseCode.TRY_AGAIN_LATER


def test_envelope_names_the_actor_of_the_request() -> None:
    event = DomainEvent("card.updated", None, None, {"x": 1})
    message = json.loads(envelope(event))
    assert message["actor"] is None
    assert message["board_id"] is None
    assert set(message) == {"type", "board_id", "actor", "data", "ts", "client_mutation_id"}
