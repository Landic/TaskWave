"""Card search (FR-SRC-01): substring of the title or description on the user's boards.

`ILIKE '%q%'` is served by the pg_trgm GIN indexes of `cards.title` and `cards.description`
and works for any language. Title matches come first, then by title similarity and freshness.
Only boards of the user's workspaces and boards shared with them are searched: public boards
of strangers stay out of the results.
"""

import re
import uuid
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, and_, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import (
    Board,
    BoardList,
    BoardMember,
    Card,
    CardLabel,
    CardMember,
    Priority,
    User,
    WorkspaceMember,
)
from app.schemas.search import DueFilter, SearchBoard, SearchHit, SearchList, SearchPage
from app.services.cards import card_preview, preview_extras

DEFAULT_LIMIT = 20
MAX_LIMIT = 50
SNIPPET_RADIUS = 70


def _like_pattern(query: str) -> str:
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def snippet(text: str, query: str, radius: int = SNIPPET_RADIUS) -> str:
    """The text around the first match, on one line; the start of the text without a match."""
    flat = re.sub(r"\s+", " ", text).strip()
    index = flat.lower().find(query.lower()) if query else -1
    if index < 0:
        return flat[: radius * 2] + ("…" if len(flat) > radius * 2 else "")
    start = max(0, index - radius)
    end = min(len(flat), index + len(query) + radius)
    return ("…" if start else "") + flat[start:end] + ("…" if end < len(flat) else "")


def _due_condition(options: list[DueFilter], now: datetime, zone: ZoneInfo) -> ColumnElement[bool]:
    """The board's due filters (FR-SRC-02) in the user's time zone."""
    local_now = now.astimezone(zone)
    day_start = datetime.combine(local_now.date(), time.min, tzinfo=zone)
    conditions: list[ColumnElement[bool]] = []
    for option in options:
        if option == "none":
            conditions.append(Card.due_date.is_(None))
        elif option == "overdue":
            conditions.append(Card.due_date < now)
        elif option == "today":
            conditions.append(
                and_(Card.due_date >= day_start, Card.due_date < day_start + timedelta(days=1))
            )
        else:  # this week: from now to the end of the 7th day
            conditions.append(
                and_(Card.due_date >= now, Card.due_date < day_start + timedelta(days=7))
            )
    return or_(false(), *conditions)


def _accessible(user: User) -> ColumnElement[bool]:
    return or_(
        Board.workspace_id.in_(
            select(WorkspaceMember.workspace_id).where(WorkspaceMember.user_id == user.id)
        ),
        Board.id.in_(select(BoardMember.board_id).where(BoardMember.user_id == user.id)),
    )


def _offset(cursor: str | None) -> int:
    if cursor is None:
        return 0
    if not cursor.isdigit() or int(cursor) > 10_000:
        raise AppError("Invalid cursor", code="invalid_cursor")
    return int(cursor)


async def search_cards(
    db: AsyncSession,
    user: User,
    query: str,
    *,
    now: datetime,
    board_id: uuid.UUID | None = None,
    label_id: uuid.UUID | None = None,
    assignee_id: uuid.UUID | None = None,
    due: list[DueFilter] | None = None,
    priority: list[Priority] | None = None,
    time_zone: str = "UTC",
    cursor: str | None = None,
    limit: int = DEFAULT_LIMIT,
) -> SearchPage:
    try:
        zone = ZoneInfo(time_zone)
    except (KeyError, ValueError):
        raise AppError("Unknown time zone", code="invalid_time_zone") from None
    offset = _offset(cursor)
    pattern = _like_pattern(query)
    in_title = Card.title.ilike(pattern, escape="\\")
    in_description = Card.description.ilike(pattern, escape="\\")

    conditions: list[ColumnElement[bool]] = [
        or_(in_title, in_description),
        Card.is_archived.is_(False),
        BoardList.is_archived.is_(False),
        Board.is_archived.is_(False),
        _accessible(user),
    ]
    if board_id is not None:
        conditions.append(Card.board_id == board_id)
    if label_id is not None:
        conditions.append(
            Card.id.in_(select(CardLabel.card_id).where(CardLabel.label_id == label_id))
        )
    if assignee_id is not None:
        conditions.append(
            Card.id.in_(select(CardMember.card_id).where(CardMember.user_id == assignee_id))
        )
    if priority:
        conditions.append(Card.priority.in_(priority))
    if due:
        conditions.append(_due_condition(due, now, zone))

    rows = (
        await db.execute(
            select(Card, BoardList.title, Board.title, Board.background, in_title.label("in_title"))
            .join(BoardList, BoardList.id == Card.list_id)
            .join(Board, Board.id == Card.board_id)
            .where(*conditions)
            .order_by(
                in_title.desc(),
                func.similarity(Card.title, query).desc(),
                Card.updated_at.desc(),
                Card.id,
            )
            .offset(offset)
            .limit(limit + 1)
        )
    ).all()
    more = len(rows) > limit
    rows = rows[:limit]
    extras = await preview_extras(db, Card.id.in_([row[0].id for row in rows])) if rows else {}

    items = [
        SearchHit(
            card=card_preview(card, extras.get(card.id)),
            board=SearchBoard(id=card.board_id, title=board_title, background=background),
            list=SearchList(id=card.list_id, title=list_title),
            matched_in="title" if matched_title else "description",
            snippet=snippet(card.description, "" if matched_title else query),
        )
        for card, list_title, board_title, background, matched_title in rows
    ]
    return SearchPage(items=items, next_cursor=str(offset + limit) if more else None)
