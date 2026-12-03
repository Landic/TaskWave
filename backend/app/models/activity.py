import uuid
from typing import Any

from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, CreatedAtMixin, UUIDPkMixin
from app.models.user import User


class ActivityLog(UUIDPkMixin, CreatedAtMixin, Base):
    """What happened on a board; the payload keeps names so deleted objects still read well."""

    __tablename__ = "activity_log"
    __table_args__ = (
        Index("ix_activity_log_board_id_created_at", "board_id", "created_at"),
        Index("ix_activity_log_card_id_created_at", "card_id", "created_at"),
    )

    board_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("boards.id", ondelete="CASCADE"))
    # Kept after the card is deleted: the board history still shows "deleted card X"
    card_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("cards.id", ondelete="SET NULL"))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(50))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")

    user: Mapped[User | None] = relationship(lazy="raise")
