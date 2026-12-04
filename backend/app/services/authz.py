"""Single permission model for workspaces and boards (ARCHITECTURE.md §6).

The effective role on a board is the strongest of: the workspace role, the board member role
and Viewer for public boards (also for signed-out visitors). Objects the user cannot see are
reported as 404 so their existence is not revealed; visible objects with too little rights
give 403.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import (
    ConflictError,
    NotFoundError,
    PermissionDeniedError,
    UnauthorizedError,
)
from app.models import (
    Attachment,
    Board,
    BoardList,
    BoardMember,
    Card,
    Checklist,
    ChecklistItem,
    Comment,
    Label,
    Role,
    User,
    Workspace,
    WorkspaceMember,
)


class WorkspaceAction(StrEnum):
    VIEW = "view"
    CREATE_BOARD = "create_board"
    # Invite people, change roles (up to your own), remove members
    MANAGE_MEMBERS = "manage_members"
    RENAME = "rename"
    DELETE = "delete"
    ASSIGN_OWNER = "assign_owner"


class BoardAction(StrEnum):
    VIEW = "view"
    # Cards, lists, labels, checklists, attachments: create/edit/move
    EDIT_CONTENT = "edit_content"
    COMMENT = "comment"
    EDIT_OWN_COMMENT = "edit_own_comment"
    # Delete other people's comments and attachments
    MODERATE = "moderate"
    # Settings, visibility, archiving, deletion (Member only for boards they created)
    MANAGE = "manage"
    MANAGE_MEMBERS = "manage_members"


WORKSPACE_MIN_ROLE: dict[WorkspaceAction, Role] = {
    WorkspaceAction.VIEW: Role.VIEWER,
    WorkspaceAction.CREATE_BOARD: Role.MEMBER,
    WorkspaceAction.MANAGE_MEMBERS: Role.ADMIN,
    WorkspaceAction.RENAME: Role.ADMIN,
    WorkspaceAction.DELETE: Role.OWNER,
    WorkspaceAction.ASSIGN_OWNER: Role.OWNER,
}

BOARD_MIN_ROLE: dict[BoardAction, Role] = {
    BoardAction.VIEW: Role.VIEWER,
    BoardAction.EDIT_CONTENT: Role.MEMBER,
    BoardAction.COMMENT: Role.MEMBER,
    BoardAction.EDIT_OWN_COMMENT: Role.MEMBER,
    BoardAction.MODERATE: Role.ADMIN,
    BoardAction.MANAGE: Role.ADMIN,
    BoardAction.MANAGE_MEMBERS: Role.ADMIN,
}


def strongest(roles: Iterable[Role | None]) -> Role | None:
    present = [role for role in roles if role is not None]
    return max(present, key=lambda role: role.rank) if present else None


def can_workspace(role: Role | None, action: WorkspaceAction) -> bool:
    return role is not None and role.at_least(WORKSPACE_MIN_ROLE[action])


def can_board(role: Role | None, action: BoardAction, *, is_creator: bool = False) -> bool:
    if role is None:
        return False
    if action is BoardAction.MANAGE and is_creator:
        return role.at_least(Role.MEMBER)
    return role.at_least(BOARD_MIN_ROLE[action])


def can_assign_role(actor: Role, current: Role | None, new: Role) -> bool:
    """Admins and owners manage members whose role (current and new) does not exceed their own."""
    if not actor.at_least(Role.ADMIN):
        return False
    if current is not None and current.rank > actor.rank:
        return False
    return new.rank <= actor.rank


@dataclass(frozen=True, slots=True)
class WorkspaceAccess:
    workspace: Workspace
    role: Role


@dataclass(frozen=True, slots=True)
class BoardAccess:
    board: Board
    # Viewer for signed-out visitors of a public board
    role: Role
    user: User | None

    @property
    def is_creator(self) -> bool:
        return self.user is not None and self.board.created_by == self.user.id


async def workspace_role(
    db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID
) -> Role | None:
    return await db.scalar(
        select(WorkspaceMember.role).where(
            WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id
        )
    )


async def board_role(db: AsyncSession, board: Board, user_id: uuid.UUID | None) -> Role | None:
    roles: list[Role | None] = [Role.VIEWER if board.is_public else None]
    if user_id is not None:
        roles.append(await workspace_role(db, board.workspace_id, user_id))
        roles.append(
            await db.scalar(
                select(BoardMember.role).where(
                    BoardMember.board_id == board.id, BoardMember.user_id == user_id
                )
            )
        )
    return strongest(roles)


async def board_roles_for(
    db: AsyncSession, user_id: uuid.UUID | None, boards: Iterable[Board]
) -> dict[uuid.UUID, Role]:
    """Effective roles for many boards in two queries (lists, favorites)."""
    boards = list(boards)
    workspace_roles: dict[uuid.UUID, Role] = {}
    member_roles: dict[uuid.UUID, Role] = {}
    if user_id is not None and boards:
        workspace_ids = {board.workspace_id for board in boards}
        rows = await db.execute(
            select(WorkspaceMember.workspace_id, WorkspaceMember.role).where(
                WorkspaceMember.user_id == user_id,
                WorkspaceMember.workspace_id.in_(workspace_ids),
            )
        )
        workspace_roles = {workspace_id: role for workspace_id, role in rows}
        rows = await db.execute(
            select(BoardMember.board_id, BoardMember.role).where(
                BoardMember.user_id == user_id,
                BoardMember.board_id.in_([board.id for board in boards]),
            )
        )
        member_roles = {board_id: role for board_id, role in rows}

    result: dict[uuid.UUID, Role] = {}
    for board in boards:
        role = strongest(
            [
                workspace_roles.get(board.workspace_id),
                member_roles.get(board.id),
                Role.VIEWER if board.is_public else None,
            ]
        )
        if role is not None:
            result[board.id] = role
    return result


def workspace_not_found() -> NotFoundError:
    return NotFoundError("Workspace not found", code="workspace_not_found")


async def load_workspace(db: AsyncSession, workspace_id: uuid.UUID) -> Workspace:
    workspace = await db.get(Workspace, workspace_id)
    if workspace is None:
        raise workspace_not_found()
    return workspace


def board_not_found() -> NotFoundError:
    return NotFoundError("Board not found", code="board_not_found")


async def get_workspace_access(
    db: AsyncSession, workspace_id: uuid.UUID, user: User, action: WorkspaceAction
) -> WorkspaceAccess:
    workspace = await db.get(Workspace, workspace_id)
    role = await workspace_role(db, workspace_id, user.id) if workspace else None
    if workspace is None or role is None:
        raise workspace_not_found()
    if not can_workspace(role, action):
        raise PermissionDeniedError()
    return WorkspaceAccess(workspace, role)


# Changing the content of an archived board is refused until it is restored
_CONTENT_ACTIONS = frozenset(
    {
        BoardAction.EDIT_CONTENT,
        BoardAction.COMMENT,
        BoardAction.EDIT_OWN_COMMENT,
        BoardAction.MODERATE,
    }
)


def board_archived() -> ConflictError:
    return ConflictError("The board is archived; restore it to make changes", code="board_archived")


async def _board_access(
    db: AsyncSession,
    board: Board | None,
    user: User | None,
    action: BoardAction,
    not_found: NotFoundError,
) -> BoardAccess:
    if board is None:
        raise not_found
    role = await board_role(db, board, user.id if user else None)
    if role is None:
        raise not_found
    access = BoardAccess(board, role, user)
    if not can_board(role, action, is_creator=access.is_creator):
        if user is None:
            raise UnauthorizedError()
        raise PermissionDeniedError()
    if action in _CONTENT_ACTIONS and board.is_archived:
        raise board_archived()
    return access


async def get_board_access(
    db: AsyncSession, board_id: uuid.UUID, user: User | None, action: BoardAction
) -> BoardAccess:
    return await _board_access(db, await db.get(Board, board_id), user, action, board_not_found())


@dataclass(frozen=True, slots=True)
class ListAccess:
    list: BoardList
    board: BoardAccess


@dataclass(frozen=True, slots=True)
class CardAccess:
    card: Card
    board: BoardAccess


def list_not_found() -> NotFoundError:
    return NotFoundError("List not found", code="list_not_found")


def card_not_found() -> NotFoundError:
    return NotFoundError("Card not found", code="card_not_found")


async def get_list_access(
    db: AsyncSession, list_id: uuid.UUID, user: User | None, action: BoardAction
) -> ListAccess:
    board_list = await db.get(BoardList, list_id)
    if board_list is None:
        raise list_not_found()
    board = await db.get(Board, board_list.board_id)
    return ListAccess(board_list, await _board_access(db, board, user, action, list_not_found()))


async def get_card_access(
    db: AsyncSession, card_id: uuid.UUID, user: User | None, action: BoardAction
) -> CardAccess:
    card = await db.get(Card, card_id)
    if card is None:
        raise card_not_found()
    board = await db.get(Board, card.board_id)
    return CardAccess(card, await _board_access(db, board, user, action, card_not_found()))


@dataclass(frozen=True, slots=True)
class LabelAccess:
    label: Label
    board: BoardAccess


@dataclass(frozen=True, slots=True)
class ChecklistAccess:
    checklist: Checklist
    card: Card
    board: BoardAccess


@dataclass(frozen=True, slots=True)
class ChecklistItemAccess:
    item: ChecklistItem
    checklist: Checklist
    card: Card
    board: BoardAccess


def label_not_found() -> NotFoundError:
    return NotFoundError("Label not found", code="label_not_found")


def checklist_not_found() -> NotFoundError:
    return NotFoundError("Checklist not found", code="checklist_not_found")


def checklist_item_not_found() -> NotFoundError:
    return NotFoundError("Checklist item not found", code="checklist_item_not_found")


async def get_label_access(
    db: AsyncSession, label_id: uuid.UUID, user: User | None, action: BoardAction
) -> LabelAccess:
    label = await db.get(Label, label_id)
    if label is None:
        raise label_not_found()
    board = await db.get(Board, label.board_id)
    return LabelAccess(label, await _board_access(db, board, user, action, label_not_found()))


async def get_checklist_access(
    db: AsyncSession, checklist_id: uuid.UUID, user: User | None, action: BoardAction
) -> ChecklistAccess:
    checklist = await db.get(Checklist, checklist_id)
    card = await db.get(Card, checklist.card_id) if checklist else None
    if checklist is None or card is None:
        raise checklist_not_found()
    board = await db.get(Board, card.board_id)
    return ChecklistAccess(
        checklist, card, await _board_access(db, board, user, action, checklist_not_found())
    )


async def get_checklist_item_access(
    db: AsyncSession, item_id: uuid.UUID, user: User | None, action: BoardAction
) -> ChecklistItemAccess:
    item = await db.get(ChecklistItem, item_id)
    if item is None:
        raise checklist_item_not_found()
    checklist = await get_checklist_access(db, item.checklist_id, user, action)
    return ChecklistItemAccess(item, checklist.checklist, checklist.card, checklist.board)


@dataclass(frozen=True, slots=True)
class CommentAccess:
    comment: Comment
    card: Card
    board: BoardAccess


@dataclass(frozen=True, slots=True)
class AttachmentAccess:
    attachment: Attachment
    card: Card
    board: BoardAccess


def comment_not_found() -> NotFoundError:
    return NotFoundError("Comment not found", code="comment_not_found")


def attachment_not_found() -> NotFoundError:
    return NotFoundError("Attachment not found", code="attachment_not_found")


async def _card_board(db: AsyncSession, card_id: uuid.UUID) -> tuple[Card | None, Board | None]:
    card = await db.get(Card, card_id)
    return card, (await db.get(Board, card.board_id) if card else None)


async def get_comment_access(
    db: AsyncSession, comment_id: uuid.UUID, user: User | None, action: BoardAction
) -> CommentAccess:
    comment = await db.get(Comment, comment_id)
    if comment is None:
        raise comment_not_found()
    card, board = await _card_board(db, comment.card_id)
    access = await _board_access(db, board, user, action, comment_not_found())
    assert card is not None  # noqa: S101 - the board exists, so does the card
    return CommentAccess(comment, card, access)


async def get_attachment_access(
    db: AsyncSession, attachment_id: uuid.UUID, user: User | None, action: BoardAction
) -> AttachmentAccess:
    attachment = await db.get(Attachment, attachment_id)
    if attachment is None:
        raise attachment_not_found()
    card, board = await _card_board(db, attachment.card_id)
    access = await _board_access(db, board, user, action, attachment_not_found())
    assert card is not None  # noqa: S101 - the board exists, so does the card
    return AttachmentAccess(attachment, card, access)
