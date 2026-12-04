"""Board labels (FR-CRD-04): a fixed palette, a default set on every new board."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError
from app.core.events import add_event
from app.models import DEFAULT_LABELS, Board, Label, User
from app.schemas.label import LabelCreate, LabelOut, LabelUpdate
from app.services.authz import BoardAccess, LabelAccess

MAX_LABELS_PER_BOARD = 50


def label_out(label: Label) -> LabelOut:
    return LabelOut.model_validate(label)


def add_default_labels(db: AsyncSession, board: Board) -> None:
    """Adds the default set to a new board (saved with the caller's commit)."""
    # Distinct timestamps keep the set in its natural order
    start = datetime.now(UTC)
    for index, (name, color) in enumerate(DEFAULT_LABELS):
        db.add(
            Label(
                board_id=board.id,
                name=name,
                color=color,
                created_at=start + timedelta(microseconds=index),
            )
        )


async def list_labels(db: AsyncSession, board_id: uuid.UUID) -> list[LabelOut]:
    labels = await db.scalars(
        select(Label).where(Label.board_id == board_id).order_by(Label.created_at, Label.id)
    )
    return [label_out(label) for label in labels]


async def create(
    db: AsyncSession, access: BoardAccess, user: User, payload: LabelCreate
) -> LabelOut:
    board = access.board
    # Serializes creation so the limit holds under concurrent requests
    await db.execute(select(Board.id).where(Board.id == board.id).with_for_update())
    count = await db.scalar(select(func.count()).where(Label.board_id == board.id))
    if (count or 0) >= MAX_LABELS_PER_BOARD:
        raise ConflictError(
            f"A board can have at most {MAX_LABELS_PER_BOARD} labels", code="too_many_labels"
        )
    label = Label(
        board_id=board.id, name=payload.name, color=payload.color, created_at=datetime.now(UTC)
    )
    db.add(label)
    await db.flush()
    out = label_out(label)
    add_event(db, "label.created", board.id, user.id, {"label": out.model_dump(mode="json")})
    await db.commit()
    return out


async def update(
    db: AsyncSession, access: LabelAccess, user: User, payload: LabelUpdate
) -> LabelOut:
    label = access.label
    changed = False
    if payload.name is not None and payload.name != label.name:
        label.name = payload.name
        changed = True
    if payload.color is not None and payload.color != label.color:
        label.color = payload.color
        changed = True
    out = label_out(label)
    if changed:
        await db.flush()
        add_event(
            db, "label.updated", label.board_id, user.id, {"label": out.model_dump(mode="json")}
        )
    await db.commit()
    return out


async def delete(db: AsyncSession, access: LabelAccess, user: User) -> None:
    """Deletes the label; it disappears from every card (cascade)."""
    label = access.label
    add_event(db, "label.deleted", label.board_id, user.id, {"label_id": str(label.id)})
    await db.delete(label)
    await db.commit()
