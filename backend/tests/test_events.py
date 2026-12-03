"""Domain events are published only for committed transactions."""

import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.events import DomainEvent, add_event, client_mutation_id_var, publish_committed


async def test_committed_events_are_published(
    db: AsyncSession, published: list[DomainEvent]
) -> None:
    board_id = uuid.uuid4()
    add_event(db, "card.created", board_id, None, {"n": 1})
    await db.commit()

    await publish_committed(db)

    assert [(e.type, e.board_id, e.data) for e in published] == [
        ("card.created", board_id, {"n": 1})
    ]


async def test_rolled_back_events_are_dropped(
    db: AsyncSession, published: list[DomainEvent]
) -> None:
    add_event(db, "card.created", uuid.uuid4(), None, {})
    await db.execute(text("SELECT 1"))
    await db.rollback()
    add_event(db, "card.updated", uuid.uuid4(), None, {})  # never committed

    await publish_committed(db)

    assert published == []


async def test_events_carry_the_client_mutation_id(
    db: AsyncSession, published: list[DomainEvent]
) -> None:
    token = client_mutation_id_var.set("m-42")
    try:
        add_event(db, "list.created", uuid.uuid4(), None, {})
    finally:
        client_mutation_id_var.reset(token)
    await db.commit()
    await publish_committed(db)

    assert published[0].client_mutation_id == "m-42"
