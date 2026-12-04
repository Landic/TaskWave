"""Cards: create, edit, archive, delete and move between lists of a board."""

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.events import add_event
from app.models import (
    Attachment,
    Board,
    BoardList,
    BoardMember,
    Card,
    CardLabel,
    CardMember,
    Checklist,
    ChecklistItem,
    Comment,
    Label,
    User,
    WorkspaceMember,
)
from app.schemas.attachment import AttachmentOut
from app.schemas.card import (
    CardCreate,
    CardMove,
    CardMoveOut,
    CardOut,
    CardPreview,
    CardUpdate,
    PositionOut,
)
from app.schemas.checklist import ChecklistItemOut, ChecklistOut
from app.schemas.label import LabelOut
from app.schemas.workspace import UserPublic
from app.services import activity
from app.services import notifications as notification_service
from app.services.authz import (
    CardAccess,
    ListAccess,
    card_not_found,
    label_not_found,
    list_not_found,
)
from app.services.lists import placement_for
from app.services.ordering import Placement
from app.storage.cleanup import delete_card_files
from app.storage.urls import attachment_url


@dataclass(slots=True)
class PreviewExtras:
    """What a board tile shows besides the card's own fields."""

    label_ids: list[uuid.UUID] = field(default_factory=list)
    member_ids: list[uuid.UUID] = field(default_factory=list)
    checklist_done: int = 0
    checklist_total: int = 0
    comments_count: int = 0
    attachments_count: int = 0


async def preview_extras(
    db: AsyncSession, cards: ColumnElement[bool]
) -> dict[uuid.UUID, PreviewExtras]:
    """Labels, assignees, checklist progress and counters of the matching cards in 5 queries."""
    card_ids = select(Card.id).where(cards)
    extras: defaultdict[uuid.UUID, PreviewExtras] = defaultdict(PreviewExtras)
    rows = await db.execute(
        select(CardLabel.card_id, CardLabel.label_id)
        .join(Label, Label.id == CardLabel.label_id)
        .where(CardLabel.card_id.in_(card_ids))
        .order_by(Label.created_at, Label.id)
    )
    for card_id, label_id in rows:
        extras[card_id].label_ids.append(label_id)
    rows = await db.execute(
        select(CardMember.card_id, CardMember.user_id)
        .where(CardMember.card_id.in_(card_ids))
        .order_by(CardMember.created_at, CardMember.user_id)
    )
    for card_id, user_id in rows:
        extras[card_id].member_ids.append(user_id)
    counts = await db.execute(
        select(
            Checklist.card_id,
            func.count(ChecklistItem.id),
            func.count(ChecklistItem.id).filter(ChecklistItem.is_done.is_(True)),
        )
        .join(ChecklistItem, ChecklistItem.checklist_id == Checklist.id)
        .where(Checklist.card_id.in_(card_ids))
        .group_by(Checklist.card_id)
    )
    for card_id, total, done in counts:
        extras[card_id].checklist_total = total
        extras[card_id].checklist_done = done
    comments = await db.execute(
        select(Comment.card_id, func.count())
        .where(Comment.card_id.in_(card_ids))
        .group_by(Comment.card_id)
    )
    for card_id, count in comments:
        extras[card_id].comments_count = count
    attachments = await db.execute(
        select(Attachment.card_id, func.count())
        .where(Attachment.card_id.in_(card_ids))
        .group_by(Attachment.card_id)
    )
    for card_id, count in attachments:
        extras[card_id].attachments_count = count
    return dict(extras)


def cover_url(card: Card) -> str | None:
    return attachment_url(card.cover_attachment_id) if card.cover_attachment_id else None


def attachment_out(attachment: Attachment, uploader: User | None) -> AttachmentOut:
    return AttachmentOut(
        id=attachment.id,
        card_id=attachment.card_id,
        filename=attachment.filename,
        size=attachment.size,
        content_type=attachment.content_type,
        is_image=attachment.content_type.startswith("image/"),
        url=attachment_url(attachment.id),
        uploaded_by=UserPublic.model_validate(uploader) if uploader else None,
        created_at=attachment.created_at,
    )


async def card_attachments(db: AsyncSession, card_id: uuid.UUID) -> list[AttachmentOut]:
    rows = await db.scalars(
        select(Attachment)
        .where(Attachment.card_id == card_id)
        .options(selectinload(Attachment.uploader))
        .order_by(Attachment.created_at.desc(), Attachment.id.desc())
    )
    return [attachment_out(item, item.uploader) for item in rows]


async def card_labels(db: AsyncSession, card_id: uuid.UUID) -> list[LabelOut]:
    labels = await db.scalars(
        select(Label)
        .join(CardLabel, CardLabel.label_id == Label.id)
        .where(CardLabel.card_id == card_id)
        .order_by(Label.created_at, Label.id)
    )
    return [LabelOut.model_validate(label) for label in labels]


async def card_members(db: AsyncSession, card_id: uuid.UUID) -> list[UserPublic]:
    users = await db.scalars(
        select(User)
        .join(CardMember, CardMember.user_id == User.id)
        .where(CardMember.card_id == card_id)
        .order_by(CardMember.created_at, User.id)
    )
    return [UserPublic.model_validate(user) for user in users]


async def card_checklists(db: AsyncSession, card_id: uuid.UUID) -> list[ChecklistOut]:
    checklists = list(
        await db.scalars(
            select(Checklist)
            .where(Checklist.card_id == card_id)
            .order_by(Checklist.position, Checklist.id)
        )
    )
    items = await db.scalars(
        select(ChecklistItem)
        .where(ChecklistItem.checklist_id.in_([checklist.id for checklist in checklists]))
        .order_by(ChecklistItem.position, ChecklistItem.id)
    )
    by_checklist: dict[uuid.UUID, list[ChecklistItemOut]] = {item.id: [] for item in checklists}
    for item in items:
        by_checklist[item.checklist_id].append(ChecklistItemOut.model_validate(item))
    return [
        ChecklistOut(
            id=checklist.id,
            card_id=checklist.card_id,
            title=checklist.title,
            position=checklist.position,
            items=by_checklist[checklist.id],
        )
        for checklist in checklists
    ]


async def card_out(db: AsyncSession, card: Card) -> CardOut:
    """The full card: fields, labels, assignees, checklists and attachments (FR-CRD-02)."""
    comments = await db.scalar(
        select(func.count()).select_from(Comment).where(Comment.card_id == card.id)
    )
    return CardOut.model_validate(card, from_attributes=True).model_copy(
        update={
            "cover_url": cover_url(card),
            "labels": await card_labels(db, card.id),
            "members": await card_members(db, card.id),
            "checklists": await card_checklists(db, card.id),
            "attachments": await card_attachments(db, card.id),
            "comments_count": comments or 0,
        }
    )


def card_preview(card: Card, extras: PreviewExtras | None = None) -> CardPreview:
    extras = extras or PreviewExtras()
    return CardPreview(
        id=card.id,
        list_id=card.list_id,
        title=card.title,
        position=card.position,
        due_date=card.due_date,
        priority=card.priority,
        cover_url=cover_url(card),
        cover_color=card.cover_color,
        has_description=bool(card.description.strip()),
        is_archived=card.is_archived,
        label_ids=extras.label_ids,
        member_ids=extras.member_ids,
        checklist_done=extras.checklist_done,
        checklist_total=extras.checklist_total,
        comments_count=extras.comments_count,
        attachments_count=extras.attachments_count,
    )


async def full_preview(db: AsyncSession, card: Card) -> CardPreview:
    extras = await preview_extras(db, Card.id == card.id)
    return card_preview(card, extras.get(card.id))


async def emit_card_updated(db: AsyncSession, card: Card, user: User) -> None:
    """Tells board viewers that the tile changed (labels, assignees, checklist progress...)."""
    preview = await full_preview(db, card)
    add_event(db, "card.updated", card.board_id, user.id, {"card": preview.model_dump(mode="json")})


def attachment_not_found() -> NotFoundError:
    return NotFoundError("Attachment not found", code="attachment_not_found")


async def _check_cover(
    db: AsyncSession, card: Card, payload: CardUpdate, changes: dict[str, Any]
) -> None:
    """The cover is an image attachment of this card or a color; setting one clears the other."""
    if payload.cover_attachment_id is not None and payload.cover_color is not None:
        raise AppError("Choose an image or a color for the cover", code="cover_conflict")
    attachment_id = changes.get("cover_attachment_id")
    if attachment_id is not None:
        attachment = await db.get(Attachment, attachment_id)
        if attachment is None or attachment.card_id != card.id:
            raise attachment_not_found()
        if not attachment.content_type.startswith("image/"):
            raise AppError("Only an image can be the cover", code="cover_not_image")
        if card.cover_color is not None:
            changes["cover_color"] = None
    elif changes.get("cover_color") is not None and card.cover_attachment_id is not None:
        changes["cover_attachment_id"] = None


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
    out = await card_out(db, card)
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
    for name in ("due_date", "priority", "cover_color", "cover_attachment_id"):
        if name in fields and getattr(payload, name) != getattr(card, name):
            changes[name] = getattr(payload, name)
    await _check_cover(db, card, payload, changes)

    if changes:
        tracked = {
            name: {"from": _json_value(getattr(card, name)), "to": _json_value(value)}
            for name, value in changes.items()
            if name in _TRACKED
        }
        if "description" in changes:
            tracked["description"] = {}
        if "cover_attachment_id" in changes:
            tracked["cover"] = {}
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
    out = await card_out(db, card)
    await emit_card_updated(db, card, user)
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
    await delete_card_files(db, Card.id == card.id)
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
    out = CardMoveOut(card=await card_out(db, card), renumbered=renumbered)
    await db.commit()
    return out


# --- Labels and assignees of a card (FR-CRD-03, FR-CRD-04) ------------------------------


async def add_label(
    db: AsyncSession, access: CardAccess, user: User, label_id: uuid.UUID
) -> CardOut:
    card = access.card
    label = await db.get(Label, label_id)
    # Only labels of the card's own board
    if label is None or label.board_id != card.board_id:
        raise label_not_found()
    result = await db.execute(
        insert(CardLabel).values(card_id=card.id, label_id=label.id).on_conflict_do_nothing()
    )
    if getattr(result, "rowcount", 0):
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="card.label_added",
            payload={"card": card.title, "label": label.name, "color": label.color.value},
        )
        await emit_card_updated(db, card, user)
    await db.commit()
    return await card_out(db, card)


async def remove_label(
    db: AsyncSession, access: CardAccess, user: User, label_id: uuid.UUID
) -> CardOut:
    card = access.card
    link = await db.get(CardLabel, (card.id, label_id))
    if link is not None:
        label = await db.get(Label, label_id)
        await db.delete(link)
        await db.flush()
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="card.label_removed",
            payload={
                "card": card.title,
                "label": label.name if label else "",
                "color": label.color.value if label else None,
            },
        )
        await emit_card_updated(db, card, user)
    await db.commit()
    return await card_out(db, card)


def assignee_not_found() -> NotFoundError:
    return NotFoundError("This user is not a member of the board", code="member_not_found")


async def _is_board_member(db: AsyncSession, board: Board, user_id: uuid.UUID) -> bool:
    """Workspace or board membership; seeing a public board is not enough to be assigned."""
    in_workspace = await db.scalar(
        select(WorkspaceMember.user_id).where(
            WorkspaceMember.workspace_id == board.workspace_id, WorkspaceMember.user_id == user_id
        )
    )
    if in_workspace is not None:
        return True
    on_board = await db.scalar(
        select(BoardMember.user_id).where(
            BoardMember.board_id == board.id, BoardMember.user_id == user_id
        )
    )
    return on_board is not None


async def add_member(
    db: AsyncSession, access: CardAccess, user: User, member_id: uuid.UUID
) -> CardOut:
    card = access.card
    board = access.board.board
    member = await db.get(User, member_id)
    if member is None or not await _is_board_member(db, board, member_id):
        raise assignee_not_found()
    result = await db.execute(
        insert(CardMember)
        # The application clock keeps assignees of one transaction in order
        .values(
            card_id=card.id, user_id=member.id, created_at=datetime.now(UTC)
        ).on_conflict_do_nothing()
    )
    if getattr(result, "rowcount", 0):
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="card.member_added",
            payload={"card": card.title, "member": member.name, "member_id": str(member.id)},
        )
        notification_service.notify(
            db,
            user_ids=[member.id],
            type_="card.assigned",
            actor=user,
            payload={
                "board_id": str(board.id),
                "board_title": board.title,
                "card_id": str(card.id),
                "card_title": card.title,
            },
        )
        await emit_card_updated(db, card, user)
    await db.commit()
    return await card_out(db, card)


async def remove_member(
    db: AsyncSession, access: CardAccess, user: User, member_id: uuid.UUID
) -> CardOut:
    card = access.card
    link = await db.get(CardMember, (card.id, member_id))
    if link is not None:
        member = await db.get(User, member_id)
        await db.delete(link)
        await db.flush()
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="card.member_removed",
            payload={
                "card": card.title,
                "member": member.name if member else "",
                "member_id": str(member_id),
            },
        )
        await emit_card_updated(db, card, user)
    await db.commit()
    return await card_out(db, card)
