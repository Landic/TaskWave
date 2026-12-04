import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, CreatedAtMixin, UUIDPkMixin
from app.models.user import User


class Comment(UUIDPkMixin, CreatedAtMixin, Base):
    """A card comment (FR-CRD-08); mentions are kept inline as `@[Name](user:uuid)`."""

    __tablename__ = "comments"
    __table_args__ = (Index("ix_comments_card_id_created_at", "card_id", "created_at"),)

    card_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    text: Mapped[str] = mapped_column(Text)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    author: Mapped[User | None] = relationship(lazy="raise")
