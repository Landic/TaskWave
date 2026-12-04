"""Due-date reminders (FR-NTF-01): assignees hear about a card once per due date.

`due_reminder_sent_at` marks the reminder; changing the due date clears it
(`app.services.cards.update_card`), so a new date gets its own reminder.
"""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import Board, BoardList, Card, CardMember
from app.services import notifications as notification_service

BATCH_SIZE = 500


async def send_due_reminders(db: AsyncSession, now: datetime) -> int:
    """Notifies assignees of cards due within the window; returns the number of cards."""
    window_end = now + timedelta(hours=get_settings().due_reminder_hours)
    rows = (
        await db.execute(
            select(Card, BoardList.title, Board.title)
            .join(BoardList, BoardList.id == Card.list_id)
            .join(Board, Board.id == Card.board_id)
            .where(
                Card.due_date.is_not(None),
                Card.due_date > now,
                Card.due_date <= window_end,
                Card.due_reminder_sent_at.is_(None),
                Card.is_archived.is_(False),
                BoardList.is_archived.is_(False),
                Board.is_archived.is_(False),
                # Only cards somebody is assigned to: an assignee added later still hears
                Card.id.in_(select(CardMember.card_id)),
            )
            .order_by(Card.due_date)
            .limit(BATCH_SIZE)
            # Several workers never remind twice
            .with_for_update(of=Card, skip_locked=True)
        )
    ).all()
    if not rows:
        return 0

    card_ids = [card.id for card, _, _ in rows]
    assignees: dict[uuid.UUID, list[uuid.UUID]] = {}
    for card_id, user_id in await db.execute(
        select(CardMember.card_id, CardMember.user_id).where(CardMember.card_id.in_(card_ids))
    ):
        assignees.setdefault(card_id, []).append(user_id)

    for card, list_title, board_title in rows:
        assert card.due_date is not None  # noqa: S101 - filtered above
        notification_service.notify(
            db,
            user_ids=assignees.get(card.id, []),
            type_="card.due_soon",
            actor=None,
            payload={
                "card_id": str(card.id),
                "card_title": card.title,
                "board_id": str(card.board_id),
                "board_title": board_title,
                "list_title": list_title,
                "due_date": card.due_date.isoformat(),
            },
        )
        card.due_reminder_sent_at = now
    await db.commit()
    return len(rows)
