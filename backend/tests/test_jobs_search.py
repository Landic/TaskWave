"""Background jobs (emails, due reminders) and card search (T14)."""

import uuid
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage as MimeMessage
from typing import Any

import pytest
from aiosmtplib import SMTPException
from arq import Retry
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.events import DomainEvent, publish_committed
from app.core.jobs import Job, enqueue_after_commit, enqueue_committed
from app.models import Board, BoardList, Card, CardLabel, CardMember, Notification, Priority
from app.services import reminders
from app.services.emails import SEND_EMAIL, invitation_email
from app.services.search import snippet
from app.worker import mailer
from app.worker.settings import EMAIL_TRIES, send_email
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
async def todo(db: AsyncSession, board: Board) -> BoardList:
    return await create_list(db, board, "To do")


# --- Invitation emails ---------------------------------------------------------------------------


async def test_email_invitation_is_sent_after_commit(
    client: AsyncClient, db: AsyncSession, team: Team, enqueued: list[Job]
) -> None:
    team.workspace.name = "R&D <core>"
    await db.flush()
    response = await client.post(
        f"{API}/workspaces/{team.workspace.id}/members",
        json={"email": "Newcomer@Example.com", "role": "member"},
        headers=team.headers["owner"],
    )
    assert response.status_code == 201, response.text
    token = response.json()["invitation"]["token"]

    assert [job.function for job in enqueued] == [SEND_EMAIL]
    message = enqueued[0].args[0]
    assert message["to"] == "newcomer@example.com"
    assert message["subject"] == "Owner invited you to R&D <core> on TaskWave"
    assert f"http://localhost:5173/invite/{token}" in message["text"]
    assert f'href="http://localhost:5173/invite/{token}"' in message["html"]
    # Names are escaped in the HTML part
    assert "R&amp;D &lt;core&gt;" in message["html"]
    assert "<core>" not in message["html"]


async def test_existing_user_and_links_get_no_email(
    client: AsyncClient, db: AsyncSession, team: Team, enqueued: list[Job]
) -> None:
    newcomer, _ = await user_with_headers(db, name="Newcomer")
    added = await client.post(
        f"{API}/workspaces/{team.workspace.id}/members",
        json={"email": newcomer.email},
        headers=team.headers["owner"],
    )
    assert added.json()["status"] == "added"
    link = await client.post(
        f"{API}/workspaces/{team.workspace.id}/invitations", json={}, headers=team.headers["owner"]
    )
    assert link.status_code == 201
    assert enqueued == []


async def test_jobs_of_a_rolled_back_transaction_are_dropped(
    db: AsyncSession, enqueued: list[Job]
) -> None:
    enqueue_after_commit(db, SEND_EMAIL, {"to": "lost@example.com"})
    await db.rollback()
    await enqueue_committed(db)
    assert enqueued == []

    enqueue_after_commit(db, SEND_EMAIL, {"to": "kept@example.com"})
    await db.commit()
    await enqueue_committed(db)
    assert [job.args[0]["to"] for job in enqueued] == ["kept@example.com"]


def sample_email() -> Any:
    return invitation_email(
        to="friend@example.com",
        inviter="Anna",
        workspace="Diploma Team",
        role="member",
        token="tok",
        expires_at=datetime(2026, 12, 11, tzinfo=UTC),
    )


async def test_worker_sends_text_and_html(monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[tuple[MimeMessage, dict[str, Any]]] = []

    async def fake_send(message: MimeMessage, **kwargs: Any) -> None:
        sent.append((message, kwargs))

    monkeypatch.setattr(mailer.aiosmtplib, "send", fake_send)
    await send_email({"job_try": 1}, sample_email())

    message, options = sent[0]
    assert message["To"] == "friend@example.com"
    assert message["From"] == "TaskWave <no-reply@taskwave.local>"
    assert [part.get_content_type() for part in message.iter_parts()] == [
        "text/plain",
        "text/html",
    ]
    assert options["hostname"] == "localhost"
    assert options["start_tls"] is False


async def test_worker_retries_smtp_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    async def broken(message: MimeMessage, **kwargs: Any) -> None:
        raise SMTPException("server is down")

    monkeypatch.setattr(mailer.aiosmtplib, "send", broken)
    with pytest.raises(Retry):
        await send_email({"job_try": 1}, sample_email())
    # The last try gives up
    with pytest.raises(SMTPException):
        await send_email({"job_try": EMAIL_TRIES}, sample_email())


# --- Due reminders -------------------------------------------------------------------------------


async def assign(db: AsyncSession, card: Card, *users: Any) -> None:
    for user in users:
        db.add(CardMember(card_id=card.id, user_id=user.id))
    await db.flush()


async def due_notifications(db: AsyncSession) -> list[Notification]:
    return list(
        await db.scalars(
            select(Notification)
            .where(Notification.type == "card.due_soon")
            .order_by(Notification.created_at)
        )
    )


async def test_reminder_once_per_due_date(
    client: AsyncClient,
    db: AsyncSession,
    team: Team,
    todo: BoardList,
    published: list[DomainEvent],
) -> None:
    now = datetime.now(UTC)
    card = await create_card(db, todo, "Defend the diploma")
    card.due_date = now + timedelta(hours=3)
    await assign(db, card, team.users["member"], team.users["viewer"])

    assert await reminders.send_due_reminders(db, now) == 1
    await publish_committed(db)
    sent = await due_notifications(db)
    assert sorted(item.user_id for item in sent) == sorted(
        [team.users["member"].id, team.users["viewer"].id]
    )
    assert sent[0].payload["card_title"] == "Defend the diploma"
    assert sent[0].payload["list_title"] == "To do"
    assert card.due_reminder_sent_at == now
    assert [event.type for event in published] == ["notification.created"] * 2

    # The next run (15 minutes later) does not repeat it
    assert await reminders.send_due_reminders(db, now + timedelta(minutes=15)) == 0
    assert len(await due_notifications(db)) == 2

    # A new due date is a new reminder
    moved = await client.patch(
        f"{API}/cards/{card.id}",
        json={"due_date": (now + timedelta(hours=5)).isoformat()},
        headers=team.headers["owner"],
    )
    assert moved.status_code == 200, moved.text
    await db.refresh(card)
    assert card.due_reminder_sent_at is None
    assert await reminders.send_due_reminders(db, now + timedelta(minutes=30)) == 1
    assert len(await due_notifications(db)) == 4


async def test_reminders_skip_cards_outside_the_rules(
    db: AsyncSession, team: Team, board: Board, todo: BoardList
) -> None:
    now = datetime.now(UTC)
    member = team.users["member"]

    later = await create_card(db, todo, "Next week")
    later.due_date = now + timedelta(hours=30)
    overdue = await create_card(db, todo, "Too late")
    overdue.due_date = now - timedelta(hours=1)
    archived = await create_card(db, todo, "Archived", is_archived=True)
    archived.due_date = now + timedelta(hours=2)
    nobody = await create_card(db, todo, "Nobody assigned")
    nobody.due_date = now + timedelta(hours=2)
    archived_board = await create_board(db, team.workspace, title="Old", is_archived=True)
    old_card = await create_card(db, await create_list(db, archived_board), "On an old board")
    old_card.due_date = now + timedelta(hours=2)
    for card in (later, overdue, archived, old_card):
        await assign(db, card, member)

    assert await reminders.send_due_reminders(db, now) == 0
    assert await due_notifications(db) == []
    # Assigned later, still within the window: the reminder comes then
    assert nobody.due_reminder_sent_at is None
    await assign(db, nobody, member)
    assert await reminders.send_due_reminders(db, now) == 1


# --- Search --------------------------------------------------------------------------------------


async def search(client: AsyncClient, headers: dict[str, str], **params: Any) -> dict[str, Any]:
    response = await client.get(f"{API}/search", params=params, headers=headers)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def titles(body: dict[str, Any]) -> list[str]:
    return [hit["card"]["title"] for hit in body["items"]]


async def test_search_finds_russian_substrings_title_first(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, todo: BoardList
) -> None:
    report = await create_card(db, todo, "Подготовить отчёт по практике")
    note = await create_card(db, todo, "Созвон с руководителем")
    note.description = "Обсудить структуру.\n\nПотом   переслать ОТЧЁТ на кафедру и ждать ответа"
    await create_card(db, todo, "Unrelated")
    await db.flush()

    body = await search(client, team.headers["viewer"], q="отчё")
    assert titles(body) == ["Подготовить отчёт по практике", "Созвон с руководителем"]
    first, second = body["items"]
    assert first["matched_in"] == "title"
    assert first["board"] == {
        "id": str(board.id),
        "title": board.title,
        "background": board.background,
    }
    assert first["list"] == {"id": str(todo.id), "title": "To do"}
    assert first["card"]["id"] == str(report.id)
    assert second["matched_in"] == "description"
    assert "переслать ОТЧЁТ на кафедру" in second["snippet"]
    assert "\n" not in second["snippet"]


async def test_search_only_covers_my_boards(
    client: AsyncClient, db: AsyncSession, team: Team, todo: BoardList
) -> None:
    await create_card(db, todo, "Secret plan")
    stranger, stranger_headers = await user_with_headers(db, name="Stranger")
    other = await create_workspace(db, stranger, "Other team")
    public = await create_board(db, other, stranger, title="Open", is_public=True)
    await create_card(db, await create_list(db, public), "Public plan")
    archived = await create_card(db, todo, "Archived plan", is_archived=True)
    assert archived.is_archived

    assert titles(await search(client, team.headers["viewer"], q="plan")) == ["Secret plan"]
    # Public boards of strangers are not searched, nor boards one cannot see
    assert titles(await search(client, team.headers["outsider"], q="plan")) == []
    assert titles(await search(client, stranger_headers, q="plan")) == ["Public plan"]


async def test_search_guest_of_one_board(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, todo: BoardList
) -> None:
    await create_card(db, todo, "Shared design")
    other = await create_board(db, team.workspace, title="Hidden")
    await create_card(db, await create_list(db, other), "Hidden design")
    added = await client.post(
        f"{API}/boards/{board.id}/members",
        json={"email": team.users["outsider"].email, "role": "viewer"},
        headers=team.headers["owner"],
    )
    assert added.status_code == 201, added.text
    assert titles(await search(client, team.headers["outsider"], q="design")) == ["Shared design"]


async def test_search_filters(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, todo: BoardList
) -> None:
    now = datetime.now(UTC)
    label = await create_label(db, board, "Backend")
    urgent = await create_card(db, todo, "Task urgent")
    urgent.priority = Priority.HIGH
    urgent.due_date = now - timedelta(hours=1)
    db.add(CardLabel(card_id=urgent.id, label_id=label.id))
    await assign(db, urgent, team.users["member"])
    calm = await create_card(db, todo, "Task calm")
    calm.priority = Priority.LOW
    week = await create_card(db, todo, "Task this week")
    week.due_date = now + timedelta(days=3)
    other_board = await create_board(db, team.workspace, title="Second")
    await create_card(db, await create_list(db, other_board), "Task elsewhere")
    await db.flush()

    headers = team.headers["owner"]
    assert titles(await search(client, headers, q="task", label_id=str(label.id))) == [
        "Task urgent"
    ]
    assert titles(await search(client, headers, q="task", assignee_id=team.id("member"))) == [
        "Task urgent"
    ]
    assert sorted(titles(await search(client, headers, q="task", priority=["high", "low"]))) == [
        "Task calm",
        "Task urgent",
    ]
    assert titles(await search(client, headers, q="task", due="overdue")) == ["Task urgent"]
    assert titles(await search(client, headers, q="task", due="week", tz="Europe/Kyiv")) == [
        "Task this week"
    ]
    no_due = await search(client, headers, q="task", due="none", board_id=str(board.id))
    assert titles(no_due) == ["Task calm"]
    both = await search(client, headers, q="task", due=["overdue", "none"], board_id=str(board.id))
    assert sorted(titles(both)) == ["Task calm", "Task urgent"]


async def test_search_pages_and_wildcards(
    client: AsyncClient, db: AsyncSession, team: Team, todo: BoardList
) -> None:
    for index in range(5):
        await create_card(db, todo, f"Page item {index}")
    await create_card(db, todo, "Grow by 100%")
    await create_card(db, todo, "Grow by 100 points")
    headers = team.headers["owner"]

    first = await search(client, headers, q="page item", limit=3)
    assert len(first["items"]) == 3
    second = await search(client, headers, q="page item", limit=3, cursor=first["next_cursor"])
    assert len(second["items"]) == 2
    assert second["next_cursor"] is None
    assert not set(titles(first)) & set(titles(second))

    # % and _ are literal characters, not patterns
    assert titles(await search(client, headers, q="100%")) == ["Grow by 100%"]
    assert titles(await search(client, headers, q="by_1")) == []


async def test_search_validation(client: AsyncClient, team: Team) -> None:
    headers = team.headers["owner"]
    for params, code in [
        ({"q": "   "}, "empty_query"),
        ({"q": "x", "cursor": "abc"}, "invalid_cursor"),
        ({"q": "x", "tz": "Mars/Base"}, "invalid_time_zone"),
    ]:
        response = await client.get(f"{API}/search", params=params, headers=headers)
        assert response.status_code == 400, params
        assert response.json()["error"]["code"] == code
    too_long = await client.get(f"{API}/search", params={"q": "x" * 201}, headers=headers)
    assert too_long.status_code == 422
    unknown = await client.get(
        f"{API}/search", params={"q": "x", "board_id": str(uuid.uuid4())}, headers=headers
    )
    assert unknown.json() == {"items": [], "next_cursor": None}


def test_snippet() -> None:
    text = "a" * 100 + " needle " + "b" * 100
    cut = snippet(text, "NEEDLE", radius=10)
    assert cut == "…" + "a" * 9 + " needle " + "b" * 9 + "…"
    assert snippet("short   text\nhere", "") == "short text here"
    assert snippet("x" * 200, "", radius=10) == "x" * 20 + "…"
