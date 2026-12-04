"""Board lists (columns): create, rename, WIP limit, archive, reorder, delete."""

import uuid

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.events import add_event
from app.models import Board, BoardList, Card, User
from app.schemas.card import Anchor, ListCreate, ListOut, ListUpdate
from app.services import activity
from app.services.authz import BoardAccess, ListAccess
from app.services.ordering import AnchorError, Placement, insertion_index, place
from app.storage.cleanup import delete_card_files


def invalid_anchor() -> AppError:
    return AppError("The neighbor is not in this list", code="invalid_anchor")


def list_out(board_list: BoardList) -> ListOut:
    return ListOut.model_validate(board_list, from_attributes=True)


async def _lock_board(db: AsyncSession, board_id: uuid.UUID) -> None:
    """Serializes changes of the list order of one board."""
    await db.execute(select(Board.id).where(Board.id == board_id).with_for_update())


async def _list_order(
    db: AsyncSession, board_id: uuid.UUID, exclude: uuid.UUID | None = None
) -> list[tuple[uuid.UUID, float]]:
    query = select(BoardList.id, BoardList.position).where(BoardList.board_id == board_id)
    if exclude is not None:
        query = query.where(BoardList.id != exclude)
    rows = await db.execute(query.order_by(BoardList.position, BoardList.id))
    return [(row.id, row.position) for row in rows]


def placement_for(siblings: list[tuple[uuid.UUID, float]], anchor: Anchor) -> Placement:
    try:
        index = insertion_index(
            [item_id for item_id, _ in siblings],
            before_id=anchor.before_id,
            after_id=anchor.after_id,
        )
    except AnchorError as exc:
        raise invalid_anchor() from exc
    return place(siblings, index)


async def _apply_renumbered(db: AsyncSession, placement: Placement) -> None:
    if placement.renumbered:
        await db.execute(
            update(BoardList),
            [{"id": item_id, "position": pos} for item_id, pos in placement.renumbered.items()],
        )


def _renumbered_json(placement: Placement) -> list[dict[str, object]]:
    return [{"id": str(item_id), "position": pos} for item_id, pos in placement.renumbered.items()]


async def create(db: AsyncSession, access: BoardAccess, user: User, payload: ListCreate) -> ListOut:
    board_id = access.board.id
    await _lock_board(db, board_id)
    placement = placement_for(await _list_order(db, board_id), payload)
    await _apply_renumbered(db, placement)
    board_list = BoardList(
        board_id=board_id,
        title=payload.title,
        wip_limit=payload.wip_limit,
        position=placement.position,
    )
    db.add(board_list)
    await db.flush()
    activity.record(
        db, board_id=board_id, user=user, action="list.created", payload={"list": payload.title}
    )
    out = list_out(board_list)
    add_event(
        db,
        "list.created",
        board_id,
        user.id,
        {"list": out.model_dump(mode="json"), "renumbered": _renumbered_json(placement)},
    )
    await db.commit()
    return out


async def update_list(
    db: AsyncSession, access: ListAccess, user: User, payload: ListUpdate
) -> ListOut:
    board_list = access.list
    board_id = board_list.board_id
    fields = payload.model_fields_set
    if "before_id" in fields or "after_id" in fields:
        await _lock_board(db, board_id)
        placement = placement_for(await _list_order(db, board_id, exclude=board_list.id), payload)
        await _apply_renumbered(db, placement)
        board_list.position = placement.position
        activity.record(
            db,
            board_id=board_id,
            user=user,
            action="list.moved",
            payload={"list": board_list.title},
        )
        add_event(
            db,
            "list.moved",
            board_id,
            user.id,
            {
                "list_id": str(board_list.id),
                "position": placement.position,
                "renumbered": _renumbered_json(placement),
            },
        )

    if payload.title is not None and payload.title != board_list.title:
        activity.record(
            db,
            board_id=board_id,
            user=user,
            action="list.renamed",
            payload={"from": board_list.title, "to": payload.title},
        )
        board_list.title = payload.title
    if "wip_limit" in fields and payload.wip_limit != board_list.wip_limit:
        activity.record(
            db,
            board_id=board_id,
            user=user,
            action="list.wip_limit_changed",
            payload={
                "list": board_list.title,
                "from": board_list.wip_limit,
                "to": payload.wip_limit,
            },
        )
        board_list.wip_limit = payload.wip_limit
    if payload.is_archived is not None and payload.is_archived != board_list.is_archived:
        board_list.is_archived = payload.is_archived
        activity.record(
            db,
            board_id=board_id,
            user=user,
            action="list.archived" if payload.is_archived else "list.restored",
            payload={"list": board_list.title},
        )

    await db.flush()
    out = list_out(board_list)
    add_event(db, "list.updated", board_id, user.id, {"list": out.model_dump(mode="json")})
    await db.commit()
    return out


async def delete_list(db: AsyncSession, access: ListAccess, user: User) -> None:
    board_list = access.list
    cards = await db.scalar(
        select(func.count()).select_from(Card).where(Card.list_id == board_list.id)
    )
    activity.record(
        db,
        board_id=board_list.board_id,
        user=user,
        action="list.deleted",
        payload={"list": board_list.title, "cards": cards or 0},
    )
    add_event(db, "list.deleted", board_list.board_id, user.id, {"list_id": str(board_list.id)})
    await delete_card_files(db, Card.list_id == board_list.id)
    await db.delete(board_list)
    await db.commit()
