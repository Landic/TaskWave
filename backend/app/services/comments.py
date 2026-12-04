"""Card comments (FR-CRD-08) and mentions (FR-CRD-09)."""

import re
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import PermissionDeniedError
from app.core.events import add_event
from app.models import Board, BoardMember, Card, Comment, User, WorkspaceMember
from app.schemas.comment import CommentCreate, CommentOut, CommentPage, CommentUpdate
from app.schemas.workspace import UserPublic
from app.services import activity
from app.services import notifications as notification_service
from app.services.activity import decode_cursor, encode_cursor
from app.services.authz import BoardAction, CardAccess, CommentAccess, can_board
from app.services.cards import emit_card_updated

DEFAULT_PAGE_SIZE = 30
MAX_PAGE_SIZE = 100
EXCERPT_LENGTH = 140

MENTION = re.compile(r"@\[([^\]\n]{1,100})\]\(user:([0-9a-fA-F-]{36})\)")


def mentioned_ids(text: str) -> list[uuid.UUID]:
    ids: dict[uuid.UUID, None] = {}
    for match in MENTION.finditer(text):
        try:
            ids[uuid.UUID(match.group(2))] = None
        except ValueError:
            continue
    return list(ids)


def excerpt(text: str) -> str:
    """Plain text for notifications and history: mentions become `@Name`."""
    plain = " ".join(MENTION.sub(lambda m: f"@{m.group(1)}", text).split())
    return plain if len(plain) <= EXCERPT_LENGTH else plain[: EXCERPT_LENGTH - 1] + "…"


def comment_out(comment: Comment, author: User | None) -> CommentOut:
    return CommentOut(
        id=comment.id,
        card_id=comment.card_id,
        author=UserPublic.model_validate(author) if author else None,
        text=comment.text,
        created_at=comment.created_at,
        edited_at=comment.edited_at,
    )


async def page(
    db: AsyncSession, card_id: uuid.UUID, *, limit: int, cursor: str | None
) -> CommentPage:
    query = select(Comment).where(Comment.card_id == card_id)
    if cursor:
        created_at, item_id = decode_cursor(cursor)
        query = query.where(
            or_(
                Comment.created_at < created_at,
                and_(Comment.created_at == created_at, Comment.id < item_id),
            )
        )
    rows = list(
        await db.scalars(
            query.options(selectinload(Comment.author))
            .order_by(Comment.created_at.desc(), Comment.id.desc())
            .limit(limit + 1)
        )
    )
    items = rows[:limit]
    return CommentPage(
        items=[comment_out(item, item.author) for item in items],
        next_cursor=(
            encode_cursor(items[-1].created_at, items[-1].id)
            if len(rows) > limit and items
            else None
        ),
    )


async def board_member_ids(
    db: AsyncSession, board: Board, user_ids: Iterable[uuid.UUID]
) -> set[uuid.UUID]:
    """Who of `user_ids` is a workspace or board member (public visibility does not count)."""
    ids = list(user_ids)
    if not ids:
        return set()
    in_workspace = await db.scalars(
        select(WorkspaceMember.user_id).where(
            WorkspaceMember.workspace_id == board.workspace_id, WorkspaceMember.user_id.in_(ids)
        )
    )
    on_board = await db.scalars(
        select(BoardMember.user_id).where(
            BoardMember.board_id == board.id, BoardMember.user_id.in_(ids)
        )
    )
    return set(in_workspace) | set(on_board)


async def _notify_mentions(
    db: AsyncSession,
    board: Board,
    card: Card,
    comment: Comment,
    author: User,
    user_ids: list[uuid.UUID],
) -> None:
    members = await board_member_ids(db, board, user_ids)
    notification_service.notify(
        db,
        user_ids=[user_id for user_id in user_ids if user_id in members],
        type_="comment.mentioned",
        actor=author,
        payload={
            "board_id": str(board.id),
            "board_title": board.title,
            "card_id": str(card.id),
            "card_title": card.title,
            "comment_id": str(comment.id),
            "excerpt": excerpt(comment.text),
        },
    )


async def create(
    db: AsyncSession, access: CardAccess, user: User, payload: CommentCreate
) -> CommentOut:
    card = access.card
    comment = Comment(
        card_id=card.id,
        author_id=user.id,
        text=payload.text,
        # The application clock keeps comments of one transaction in order
        created_at=datetime.now(UTC),
    )
    db.add(comment)
    await db.flush()
    activity.record(
        db,
        board_id=card.board_id,
        card_id=card.id,
        user=user,
        action="comment.added",
        payload={
            "card": card.title,
            "comment_id": str(comment.id),
            "excerpt": excerpt(comment.text),
        },
    )
    await _notify_mentions(db, access.board.board, card, comment, user, mentioned_ids(comment.text))
    out = comment_out(comment, user)
    add_event(
        db, "comment.created", card.board_id, user.id, {"comment": out.model_dump(mode="json")}
    )
    await emit_card_updated(db, card, user)
    await db.commit()
    return out


def not_author() -> PermissionDeniedError:
    return PermissionDeniedError("Only the author can edit this comment", code="not_comment_author")


async def update(
    db: AsyncSession, access: CommentAccess, user: User, payload: CommentUpdate
) -> CommentOut:
    comment = access.comment
    if comment.author_id != user.id:
        raise not_author()
    if payload.text != comment.text:
        before = set(mentioned_ids(comment.text))
        comment.text = payload.text
        comment.edited_at = datetime.now(UTC)
        await db.flush()
        # Only people mentioned for the first time are notified
        added = [user_id for user_id in mentioned_ids(comment.text) if user_id not in before]
        await _notify_mentions(db, access.board.board, access.card, comment, user, added)
        add_event(
            db,
            "comment.updated",
            access.card.board_id,
            user.id,
            {"comment": comment_out(comment, user).model_dump(mode="json")},
        )
    out = comment_out(comment, user)
    await db.commit()
    return out


async def delete(db: AsyncSession, access: CommentAccess, user: User) -> None:
    """The author deletes their comment; admins and owners delete anyone's (moderation)."""
    comment, card = access.comment, access.card
    is_author = comment.author_id == user.id
    if not is_author and not can_board(access.board.role, BoardAction.MODERATE):
        raise PermissionDeniedError("You cannot delete this comment", code="not_comment_author")
    add_event(
        db,
        "comment.deleted",
        card.board_id,
        user.id,
        {"comment_id": str(comment.id), "card_id": str(card.id)},
    )
    await db.delete(comment)
    await db.flush()
    await emit_card_updated(db, card, user)
    await db.commit()
