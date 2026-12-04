"""Test data factories and helpers for API tests."""

import itertools
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, hash_password
from app.models import Board, BoardList, Card, Label, LabelColor, Role, User, Workspace
from app.services import workspaces as workspace_service

DEFAULT_PASSWORD = "Secret123"
_counter = itertools.count(1)


async def create_user(
    db: AsyncSession,
    *,
    email: str | None = None,
    name: str = "Test User",
    password: str = DEFAULT_PASSWORD,
) -> User:
    user = User(
        email=(email or f"user{next(_counter)}@example.com").lower(),
        name=name,
        password_hash=hash_password(password),
    )
    db.add(user)
    await db.flush()
    return user


async def register(client: AsyncClient, **overrides: Any) -> dict[str, Any]:
    payload = {
        "email": f"user{next(_counter)}@example.com",
        "password": DEFAULT_PASSWORD,
        "name": "Anna",
        **overrides,
    }
    response = await client.post("/api/v1/auth/register", json=payload)
    assert response.status_code == 201, response.text
    return dict(response.json())


async def login(
    client: AsyncClient, email: str, password: str = DEFAULT_PASSWORD, **extra: Any
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": password, **extra}
    )
    assert response.status_code == 200, response.text
    return dict(response.json())


def auth_headers(access_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {access_token}"}


async def user_with_headers(db: AsyncSession, **kwargs: Any) -> tuple[User, dict[str, str]]:
    """A user created directly in the DB plus ready Authorization headers."""
    user = await create_user(db, **kwargs)
    return user, auth_headers(create_access_token(user.id))


async def create_workspace(
    db: AsyncSession,
    owner: User,
    name: str = "Diploma Team",
    members: Iterable[tuple[User, Role]] = (),
) -> Workspace:
    workspace = await workspace_service.create(db, owner, name)
    for user, role in members:
        await workspace_service.add_member(db, workspace.id, user, role)
    return workspace


@dataclass
class Team:
    """A workspace with one user per role and an outsider, each with auth headers."""

    workspace: Workspace
    users: dict[str, User]
    headers: dict[str, dict[str, str]]

    def id(self, name: str) -> str:
        return str(self.users[name].id)


async def build_team(db: AsyncSession) -> Team:
    users: dict[str, User] = {}
    headers: dict[str, dict[str, str]] = {}
    for name in ("owner", "admin", "member", "viewer", "outsider"):
        users[name], headers[name] = await user_with_headers(db, name=name.title())
    workspace = await create_workspace(
        db,
        users["owner"],
        members=[
            (users["admin"], Role.ADMIN),
            (users["member"], Role.MEMBER),
            (users["viewer"], Role.VIEWER),
        ],
    )
    return Team(workspace, users, headers)


async def create_board(
    db: AsyncSession,
    workspace: Workspace,
    creator: User | None = None,
    *,
    title: str = "TaskWave development",
    is_public: bool = False,
    is_archived: bool = False,
) -> Board:
    board = Board(
        workspace_id=workspace.id,
        title=title,
        is_public=is_public,
        is_archived=is_archived,
        created_by=creator.id if creator else workspace.owner_id,
    )
    db.add(board)
    await db.flush()
    await db.refresh(board)
    return board


async def create_list(
    db: AsyncSession, board: Board, title: str = "To do", *, position: float | None = None
) -> BoardList:
    if position is None:
        position = 1024.0 * (
            len(
                (await db.scalars(select(BoardList.id).where(BoardList.board_id == board.id))).all()
            )
            + 1
        )
    board_list = BoardList(board_id=board.id, title=title, position=position)
    db.add(board_list)
    await db.flush()
    await db.refresh(board_list)
    return board_list


async def create_card(
    db: AsyncSession,
    board_list: BoardList,
    title: str = "Card",
    *,
    position: float | None = None,
    is_archived: bool = False,
) -> Card:
    if position is None:
        position = 1024.0 * (
            len((await db.scalars(select(Card.id).where(Card.list_id == board_list.id))).all()) + 1
        )
    card = Card(
        list_id=board_list.id,
        board_id=board_list.board_id,
        title=title,
        position=position,
        is_archived=is_archived,
    )
    db.add(card)
    await db.flush()
    await db.refresh(card)
    return card


async def create_label(
    db: AsyncSession, board: Board, name: str = "Frontend", color: LabelColor = LabelColor.BLUE
) -> Label:
    label = Label(board_id=board.id, name=name, color=color, created_at=datetime.now(UTC))
    db.add(label)
    await db.flush()
    await db.refresh(label)
    return label
