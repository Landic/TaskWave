"""Card checklists and their items (FR-CRD-05): order, toggling, moving between checklists."""

import uuid

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ConflictError
from app.core.events import add_event
from app.models import Card, Checklist, ChecklistItem, User
from app.schemas.anchor import Anchor
from app.schemas.checklist import (
    CardChecklists,
    ChecklistCreate,
    ChecklistItemCreate,
    ChecklistItemUpdate,
    ChecklistUpdate,
)
from app.services import activity
from app.services.authz import (
    CardAccess,
    ChecklistAccess,
    ChecklistItemAccess,
    card_not_found,
    checklist_not_found,
)
from app.services.cards import card_checklists, emit_card_updated
from app.services.lists import placement_for
from app.services.ordering import Placement

MAX_CHECKLISTS_PER_CARD = 20
MAX_ITEMS_PER_CHECKLIST = 200

_ANCHOR_FIELDS = frozenset({"before_id", "after_id"})


def _moves(payload: Anchor) -> bool:
    return bool(payload.model_fields_set & _ANCHOR_FIELDS)


async def _lock_card(db: AsyncSession, card_id: uuid.UUID) -> None:
    """Serializes changes of the checklists of one card (order and limits)."""
    locked = await db.scalar(select(Card.id).where(Card.id == card_id).with_for_update())
    if locked is None:  # deleted meanwhile
        raise card_not_found()


async def _checklist_order(
    db: AsyncSession, card_id: uuid.UUID, exclude: uuid.UUID | None = None
) -> list[tuple[uuid.UUID, float]]:
    query = select(Checklist.id, Checklist.position).where(Checklist.card_id == card_id)
    if exclude is not None:
        query = query.where(Checklist.id != exclude)
    rows = await db.execute(query.order_by(Checklist.position, Checklist.id))
    return [(row.id, row.position) for row in rows]


async def _item_order(
    db: AsyncSession, checklist_id: uuid.UUID, exclude: uuid.UUID | None = None
) -> list[tuple[uuid.UUID, float]]:
    query = select(ChecklistItem.id, ChecklistItem.position).where(
        ChecklistItem.checklist_id == checklist_id
    )
    if exclude is not None:
        query = query.where(ChecklistItem.id != exclude)
    rows = await db.execute(query.order_by(ChecklistItem.position, ChecklistItem.id))
    return [(row.id, row.position) for row in rows]


async def _renumber(
    db: AsyncSession, model: type[Checklist] | type[ChecklistItem], placement: Placement
) -> None:
    if placement.renumbered:
        await db.execute(
            update(model),
            [{"id": item_id, "position": pos} for item_id, pos in placement.renumbered.items()],
        )


async def _finish(db: AsyncSession, card: Card, user: User) -> CardChecklists:
    await db.flush()
    await emit_card_updated(db, card, user)
    out = CardChecklists(card_id=card.id, checklists=await card_checklists(db, card.id))
    # An open card window replaces its checklists with these
    add_event(db, "checklist.updated", card.board_id, user.id, out.model_dump(mode="json"))
    await db.commit()
    return out


def _self_anchor(item_id: uuid.UUID, payload: Anchor) -> None:
    if item_id in (payload.before_id, payload.after_id):
        raise AppError("An item cannot be placed next to itself", code="invalid_anchor")


# --- Checklists -----------------------------------------------------------------------------


async def create_checklist(
    db: AsyncSession, access: CardAccess, user: User, payload: ChecklistCreate
) -> CardChecklists:
    card = access.card
    await _lock_card(db, card.id)
    siblings = await _checklist_order(db, card.id)
    if len(siblings) >= MAX_CHECKLISTS_PER_CARD:
        raise ConflictError(
            f"A card can have at most {MAX_CHECKLISTS_PER_CARD} checklists",
            code="too_many_checklists",
        )
    placement = placement_for(siblings, payload)
    await _renumber(db, Checklist, placement)
    db.add(Checklist(card_id=card.id, title=payload.title, position=placement.position))
    activity.record(
        db,
        board_id=card.board_id,
        card_id=card.id,
        user=user,
        action="checklist.created",
        payload={"card": card.title, "checklist": payload.title},
    )
    return await _finish(db, card, user)


async def update_checklist(
    db: AsyncSession, access: ChecklistAccess, user: User, payload: ChecklistUpdate
) -> CardChecklists:
    checklist, card = access.checklist, access.card
    if payload.title is not None:
        checklist.title = payload.title
    if _moves(payload):
        _self_anchor(checklist.id, payload)
        await _lock_card(db, card.id)
        placement = placement_for(
            await _checklist_order(db, card.id, exclude=checklist.id), payload
        )
        await _renumber(db, Checklist, placement)
        checklist.position = placement.position
    return await _finish(db, card, user)


async def delete_checklist(db: AsyncSession, access: ChecklistAccess, user: User) -> None:
    checklist, card = access.checklist, access.card
    activity.record(
        db,
        board_id=card.board_id,
        card_id=card.id,
        user=user,
        action="checklist.deleted",
        payload={"card": card.title, "checklist": checklist.title},
    )
    await db.delete(checklist)
    await _finish(db, card, user)


# --- Items ----------------------------------------------------------------------------------


async def _check_item_limit(db: AsyncSession, checklist_id: uuid.UUID) -> None:
    count = await db.scalar(select(func.count()).where(ChecklistItem.checklist_id == checklist_id))
    if (count or 0) >= MAX_ITEMS_PER_CHECKLIST:
        raise ConflictError(
            f"A checklist can have at most {MAX_ITEMS_PER_CHECKLIST} items",
            code="too_many_items",
        )


async def create_item(
    db: AsyncSession, access: ChecklistAccess, user: User, payload: ChecklistItemCreate
) -> CardChecklists:
    checklist, card = access.checklist, access.card
    await _lock_card(db, card.id)
    await _check_item_limit(db, checklist.id)
    placement = placement_for(await _item_order(db, checklist.id), payload)
    await _renumber(db, ChecklistItem, placement)
    db.add(ChecklistItem(checklist_id=checklist.id, text=payload.text, position=placement.position))
    return await _finish(db, card, user)


async def update_item(
    db: AsyncSession, access: ChecklistItemAccess, user: User, payload: ChecklistItemUpdate
) -> CardChecklists:
    item, card = access.item, access.card
    if payload.text is not None:
        item.text = payload.text
    if payload.is_done is not None and payload.is_done != item.is_done:
        item.is_done = payload.is_done
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="checklist.item_completed" if item.is_done else "checklist.item_uncompleted",
            payload={"card": card.title, "item": item.text},
        )

    target_id = payload.checklist_id or item.checklist_id
    if _moves(payload) or target_id != item.checklist_id:
        _self_anchor(item.id, payload)
        await _lock_card(db, card.id)
        if target_id != item.checklist_id:
            target = await db.get(Checklist, target_id)
            # Items move only between checklists of the same card
            if target is None or target.card_id != card.id:
                raise checklist_not_found()
            await _check_item_limit(db, target.id)
        placement = placement_for(await _item_order(db, target_id, exclude=item.id), payload)
        await _renumber(db, ChecklistItem, placement)
        item.checklist_id = target_id
        item.position = placement.position
    return await _finish(db, card, user)


async def delete_item(db: AsyncSession, access: ChecklistItemAccess, user: User) -> None:
    await db.delete(access.item)
    await _finish(db, access.card, user)
