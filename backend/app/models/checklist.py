import uuid

from sqlalchemy import Boolean, Float, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, CreatedAtMixin, UUIDPkMixin


class Checklist(UUIDPkMixin, CreatedAtMixin, Base):
    __tablename__ = "checklists"
    __table_args__ = (Index("ix_checklists_card_id_position", "card_id", "position"),)

    card_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(100))
    position: Mapped[float] = mapped_column(Float)


class ChecklistItem(UUIDPkMixin, CreatedAtMixin, Base):
    __tablename__ = "checklist_items"
    __table_args__ = (
        Index("ix_checklist_items_checklist_id_position", "checklist_id", "position"),
    )

    checklist_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("checklists.id", ondelete="CASCADE"))
    text: Mapped[str] = mapped_column(String(500))
    is_done: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    position: Mapped[float] = mapped_column(Float)
