"""Cards: create, edit, archive, delete and move between lists of a board."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ConflictError
from app.core.events import add_event
from app.models import BoardList, Card, User
from app.schemas.card import (
    CardCreate,
    CardMove,
    CardMoveOut,
    CardOut,
    CardPreview,
    CardUpdate,
    PositionOut,
)
from app.services import activity
from app.services.authz import CardAccess, ListAccess, card_not_found, list_not_found
from app.services.lists import placement_for
from app.services.ordering import Placement


def card_out(card: Card) -> CardOut:
    return CardOut.model_validate(card, from_attributes=True)


def card_preview(card: Card) -> CardPreview:
    return CardPreview(
        id=card.id,
        list_id=card.list_id,
        title=card.title,
        position=card.position,
        due_date=card.due_date,
        priority=card.priority,
        cover_url=card.cover_url,
        cover_color=card.cover_color,
        has_description=bool(card.description.strip()),
        is_archived=card.is_archived,
    )


def list_archived() -> ConflictError:
    return ConflictError("The list is archived", code="list_archived")


async def _card_order(
    db: AsyncSession, list_id: uuid.UUID, exclude: uuid.UUID | None = None
) -> list[tuple[uuid.UUID, float]]:
    query = select(Card.id, Card.position).where(Card.list_id == list_id)
    if exclude is not None:
        query = query.where(Card.id != exclude)
    rows = await db.execute(query.order_by(Card.position, Card.id))
    return [(row.id, row.position) for row in rows]


async def _lock_lists(db: AsyncSession, *list_ids: uuid.UUID) -> None:
    """Row locks on the lists whose card order changes (in id order, so moves can't deadlock)."""
    await db.execute(
        select(BoardList.id)
        .where(BoardList.id.in_(set(list_ids)))
        .order_by(BoardList.id)
        .with_for_update()
    )


async def _apply_renumbered(db: AsyncSession, placement: Placement) -> None:
    if placement.renumbered:
        await db.execute(
            update(Card),
            [{"id": item_id, "position": pos} for item_id, pos in placement.renumbered.items()],
        )


def _renumbered(placement: Placement) -> list[PositionOut]:
    return [PositionOut(id=item_id, position=pos) for item_id, pos in placement.renumbered.items()]


async def create(db: AsyncSession, access: ListAccess, user: User, payload: CardCreate) -> CardOut:
    board_list = access.list
    if board_list.is_archived:
        raise list_archived()
    await _lock_lists(db, board_list.id)
    placement = placement_for(await _card_order(db, board_list.id), payload)
    await _apply_renumbered(db, placement)
    card = Card(
        list_id=board_list.id,
        board_id=board_list.board_id,
        title=payload.title,
        description=payload.description,
        due_date=payload.due_date,
        priority=payload.priority,
        cover_color=payload.cover_color,
        position=placement.position,
        created_by=user.id,
    )
    db.add(card)
    await db.flush()
    await db.refresh(card)
    activity.record(
        db,
        board_id=card.board_id,
        card_id=card.id,
        user=user,
        action="card.created",
        payload={"card": card.title, "list": board_list.title},
    )
    out = card_out(card)
    add_event(
        db,
        "card.created",
        card.board_id,
        user.id,
        {
            "card": card_preview(card).model_dump(mode="json"),
            "renumbered": [item.model_dump(mode="json") for item in _renumbered(placement)],
        },
    )
    await db.commit()
    return out


def _json_value(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


# Fields whose old and new values go into the history
_TRACKED = ("title", "due_date", "priority", "cover_color")


async def update_card(
    db: AsyncSession, access: CardAccess, user: User, payload: CardUpdate
) -> CardOut:
    card = access.card
    fields = payload.model_fields_set
    changes: dict[str, Any] = {}
    # null means "unchanged" for these, but "clear" for due_date, priority and cover_color
    for name in ("title", "description"):
        value = getattr(payload, name)
        if value is not None and value != getattr(card, name):
            changes[name] = value
    for name in ("due_date", "priority", "cover_color"):
        if name in fields and getattr(payload, name) != getattr(card, name):
            changes[name] = getattr(payload, name)

    if changes:
        tracked = {
            name: {"from": _json_value(getattr(card, name)), "to": _json_value(value)}
            for name, value in changes.items()
            if name in _TRACKED
        }
        if "description" in changes:
            tracked["description"] = {}
        for name, value in changes.items():
            setattr(card, name, value)
        if "due_date" in changes:
            card.due_reminder_sent_at = None
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="card.updated",
            payload={"card": card.title, "changes": tracked},
        )

    if payload.is_archived is not None and payload.is_archived != card.is_archived:
        card.is_archived = payload.is_archived
        card.archived_at = datetime.now(UTC) if payload.is_archived else None
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="card.archived" if payload.is_archived else "card.restored",
            payload={"card": card.title},
        )

    await db.flush()
    await db.refresh(card)
    out = card_out(card)
    add_event(
        db,
        "card.updated",
        card.board_id,
        user.id,
        {"card": card_preview(card).model_dump(mode="json")},
    )
    await db.commit()
    return out


async def delete_card(db: AsyncSession, access: CardAccess, user: User) -> None:
    card = access.card
    activity.record(
        db,
        board_id=card.board_id,
        card_id=None,
        user=user,
        action="card.deleted",
        payload={"card": card.title},
    )
    add_event(
        db,
        "card.deleted",
        card.board_id,
        user.id,
        {"card_id": str(card.id), "list_id": str(card.list_id)},
    )
    await db.delete(card)
    await db.commit()


async def move(db: AsyncSession, access: CardAccess, user: User, payload: CardMove) -> CardMoveOut:
    card = access.card
    source_id = card.list_id
    target = await db.get(BoardList, payload.list_id)
    if target is None or target.board_id != card.board_id:
        raise list_not_found()
    if target.is_archived:
        raise list_archived()
    if payload.after_id == card.id or payload.before_id == card.id:
        raise AppError("A card cannot be placed next to itself", code="invalid_anchor")

    await _lock_lists(db, source_id, target.id)
    # Re-read the card under the lock: a concurrent move may have changed it
    locked = await db.scalar(
        select(Card)
        .where(Card.id == card.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if locked is None:  # deleted meanwhile
        raise card_not_found()
    card = locked
    source_id = card.list_id

    placement = placement_for(await _card_order(db, target.id, exclude=card.id), payload)
    await _apply_renumbered(db, placement)
    card.list_id = target.id
    card.position = placement.position

    if source_id != target.id:
        source_title = await db.scalar(select(BoardList.title).where(BoardList.id == source_id))
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="card.moved",
            payload={"card": card.title, "from": source_title, "to": target.title},
        )
    await db.flush()
    await db.refresh(card)
    renumbered = _renumbered(placement)
    add_event(
        db,
        "card.moved",
        card.board_id,
        user.id,
        {
            "card_id": str(card.id),
            "from_list_id": str(source_id),
            "to_list_id": str(target.id),
            "position": card.position,
            "renumbered": [item.model_dump(mode="json") for item in renumbered],
        },
    )
    out = CardMoveOut(card=card_out(card), renumbered=renumbered)
    await db.commit()
    return out
