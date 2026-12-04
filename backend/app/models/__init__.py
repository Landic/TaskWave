"""SQLAlchemy models. All modules are imported here so Alembic can autogenerate migrations."""

from app.core.db import Base
from app.models.activity import ActivityLog
from app.models.attachment import Attachment
from app.models.board import Board, BoardFavorite, BoardMember
from app.models.card import BoardList, Card, CardMember, Priority
from app.models.checklist import Checklist, ChecklistItem
from app.models.comment import Comment
from app.models.enums import Role
from app.models.label import DEFAULT_LABELS, CardLabel, Label, LabelColor
from app.models.notification import Notification
from app.models.user import RefreshToken, User
from app.models.workspace import Invitation, Workspace, WorkspaceMember

__all__ = [
    "DEFAULT_LABELS",
    "ActivityLog",
    "Attachment",
    "Base",
    "Board",
    "BoardFavorite",
    "BoardList",
    "BoardMember",
    "Card",
    "CardLabel",
    "CardMember",
    "Checklist",
    "ChecklistItem",
    "Comment",
    "Invitation",
    "Label",
    "LabelColor",
    "Notification",
    "Priority",
    "RefreshToken",
    "Role",
    "User",
    "Workspace",
    "WorkspaceMember",
]
