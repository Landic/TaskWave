import uuid
from enum import StrEnum

from sqlalchemy import Enum, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, CreatedAtMixin, UUIDPkMixin


class LabelColor(StrEnum):
    """Fixed palette: chips stay readable in both themes."""

    BLUE = "blue"
    GREEN = "green"
    ORANGE = "orange"
    RED = "red"
    VIOLET = "violet"
    PINK = "pink"
    TEAL = "teal"
    SLATE = "slate"


LabelColorType = Enum(
    LabelColor,
    name="label_color",
    values_callable=lambda enum: [item.value for item in enum],
)

# Labels every new board starts with (FR-CRD-04)
DEFAULT_LABELS: tuple[tuple[str, LabelColor], ...] = (
    ("Bug", LabelColor.RED),
    ("Feature", LabelColor.GREEN),
    ("Frontend", LabelColor.BLUE),
    ("Backend", LabelColor.TEAL),
    ("UI", LabelColor.VIOLET),
    ("Urgent", LabelColor.ORANGE),
)


class Label(UUIDPkMixin, CreatedAtMixin, Base):
    __tablename__ = "labels"
    __table_args__ = (Index("ix_labels_board_id", "board_id"),)

    board_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("boards.id", ondelete="CASCADE"))
    # May be empty: a color-only label
    name: Mapped[str] = mapped_column(String(30), default="", server_default="")
    color: Mapped[LabelColor] = mapped_column(LabelColorType)


class CardLabel(Base):
    __tablename__ = "card_labels"

    card_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), primary_key=True
    )
    label_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("labels.id", ondelete="CASCADE"), primary_key=True, index=True
    )
