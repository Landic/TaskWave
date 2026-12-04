import uuid
from typing import Any

from sqlalchemy import Boolean, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, CreatedAtMixin, UUIDPkMixin
from app.models.user import User


class Notification(UUIDPkMixin, CreatedAtMixin, Base):
    """In-app notification (FR-NTF-01). The payload keeps names and ids for the link."""

    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_user_id_is_read_created_at", "user_id", "is_read", "created_at"),
        Index("ix_notifications_user_id_created_at", "user_id", "created_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # Who caused it; null for system notifications (due dates) or deleted users
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    type: Mapped[str] = mapped_column(String(50))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    actor: Mapped[User | None] = relationship(foreign_keys=[actor_id], lazy="raise")
