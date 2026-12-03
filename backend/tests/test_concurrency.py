"""Simultaneous moves in separate transactions (real commits, cleaned up afterwards)."""

import asyncio
import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.security import hash_password
from app.models import Board, BoardList, Card, User
from app.schemas.card import CardMove
from app.services import authz
from app.services import cards as card_service
from app.services import workspaces as workspace_service
from app.services.authz import BoardAction


@pytest.fixture
async def committed(engine: AsyncEngine) -> AsyncIterator[dict[str, uuid.UUID]]:
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as db:
        user = User(
            email=f"race-{uuid.uuid4().hex[:8]}@example.com",
            name="Race",
            password_hash=hash_password("Secret123"),
        )
        db.add(user)
        await db.flush()
        workspace = await workspace_service.create(db, user, "Race")
        board = Board(workspace_id=workspace.id, title="Race", created_by=user.id)
        db.add(board)
        await db.flush()
        lists = [
            BoardList(board_id=board.id, title=t, position=1024.0 * (i + 1))
            for i, t in enumerate("AB")
        ]
        db.add_all(lists)
        await db.flush()
        db.add_all(
            Card(list_id=lists[0].id, board_id=board.id, title=f"C{i}", position=1024.0 * (i + 1))
            for i in range(10)
        )
        await db.commit()
        ids = {"user": user.id, "workspace": workspace.id, "a": lists[0].id, "b": lists[1].id}
    yield ids
    async with sessions() as db:
        await db.execute(delete(User).where(User.id == ids["user"]))
        from app.models import Workspace

        await db.execute(delete(Workspace).where(Workspace.id == ids["workspace"]))
        await db.commit()


async def _move(
    engine: AsyncEngine, user_id: uuid.UUID, card_id: uuid.UUID, list_id: uuid.UUID
) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as db:
        user = await db.get(User, user_id)
        assert user is not None
        access = await authz.get_card_access(db, card_id, user, BoardAction.EDIT_CONTENT)
        await card_service.move(db, access, user, CardMove(list_id=list_id))


async def _positions(engine: AsyncEngine, list_id: uuid.UUID) -> list[float]:
    async with AsyncSession(engine) as db:
        return list(await db.scalars(select(Card.position).where(Card.list_id == list_id)))


async def test_parallel_moves_get_distinct_positions(
    engine: AsyncEngine, committed: dict[str, uuid.UUID]
) -> None:
    async with AsyncSession(engine) as db:
        card_ids = list(await db.scalars(select(Card.id).where(Card.list_id == committed["a"])))

    # Everything to the end of B at once: without row locks positions would collide
    await asyncio.gather(*(_move(engine, committed["user"], c, committed["b"]) for c in card_ids))
    positions = await _positions(engine, committed["b"])
    assert len(positions) == 10
    assert len(set(positions)) == 10

    # Moves in both directions at once must not deadlock
    await asyncio.gather(
        *(
            _move(engine, committed["user"], c, committed["a"] if i % 2 else committed["b"])
            for i, c in enumerate(card_ids)
        )
    )
    a, b = await _positions(engine, committed["a"]), await _positions(engine, committed["b"])
    assert len(a) + len(b) == 10
    assert len(set(a)) == len(a)
    assert len(set(b)) == len(b)
