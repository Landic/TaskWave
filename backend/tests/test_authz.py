"""Table tests for the permission matrix (ARCHITECTURE.md §6): every role × action cell."""

import pytest

from app.models import Role
from app.services.authz import (
    BoardAction,
    WorkspaceAction,
    can_assign_role,
    can_board,
    can_workspace,
    strongest,
)

O, A, M, V = Role.OWNER, Role.ADMIN, Role.MEMBER, Role.VIEWER  # noqa: E741 - compact matrix
ALL_ROLES = [O, A, M, V]

# action -> roles that are allowed
BOARD_MATRIX: dict[BoardAction, set[Role]] = {
    BoardAction.VIEW: {O, A, M, V},
    BoardAction.EDIT_CONTENT: {O, A, M},
    BoardAction.COMMENT: {O, A, M},
    BoardAction.EDIT_OWN_COMMENT: {O, A, M},
    BoardAction.MODERATE: {O, A},
    BoardAction.MANAGE: {O, A},
    BoardAction.MANAGE_MEMBERS: {O, A},
}

WORKSPACE_MATRIX: dict[WorkspaceAction, set[Role]] = {
    WorkspaceAction.VIEW: {O, A, M, V},
    WorkspaceAction.CREATE_BOARD: {O, A, M},
    WorkspaceAction.MANAGE_MEMBERS: {O, A},
    WorkspaceAction.RENAME: {O, A},
    WorkspaceAction.DELETE: {O},
    WorkspaceAction.ASSIGN_OWNER: {O},
}


def test_matrices_cover_every_action() -> None:
    assert set(BOARD_MATRIX) == set(BoardAction)
    assert set(WORKSPACE_MATRIX) == set(WorkspaceAction)


@pytest.mark.parametrize("role", ALL_ROLES)
@pytest.mark.parametrize("action", list(BoardAction))
def test_board_matrix(action: BoardAction, role: Role) -> None:
    assert can_board(role, action) is (role in BOARD_MATRIX[action])


@pytest.mark.parametrize("role", ALL_ROLES)
@pytest.mark.parametrize("action", list(WorkspaceAction))
def test_workspace_matrix(action: WorkspaceAction, role: Role) -> None:
    assert can_workspace(role, action) is (role in WORKSPACE_MATRIX[action])


@pytest.mark.parametrize(("role", "allowed"), [(O, True), (A, True), (M, True), (V, False)])
def test_board_creator_may_manage_own_board_from_member_up(role: Role, allowed: bool) -> None:
    assert can_board(role, BoardAction.MANAGE, is_creator=True) is allowed
    # Being the creator grants nothing else
    assert can_board(role, BoardAction.MODERATE, is_creator=True) is (role in {O, A})


@pytest.mark.parametrize("action", list(BoardAction))
def test_no_role_means_no_access(action: BoardAction) -> None:
    assert can_board(None, action) is False
    assert can_board(None, action, is_creator=True) is False


@pytest.mark.parametrize("action", list(WorkspaceAction))
def test_no_workspace_role_means_no_access(action: WorkspaceAction) -> None:
    assert can_workspace(None, action) is False


@pytest.mark.parametrize(
    ("actor", "current", "new", "allowed"),
    [
        # Owners may assign any role, including owner
        (O, M, O, True),
        (O, O, V, True),
        (O, None, A, True),
        # Admins work up to their own level and never touch owners
        (A, M, A, True),
        (A, V, M, True),
        (A, None, A, True),
        (A, M, O, False),
        (A, O, M, False),
        (A, None, O, False),
        # Members and viewers cannot manage roles at all
        (M, V, V, False),
        (M, None, M, False),
        (V, None, V, False),
    ],
)
def test_can_assign_role(actor: Role, current: Role | None, new: Role, allowed: bool) -> None:
    assert can_assign_role(actor, current, new) is allowed


def test_strongest_role() -> None:
    assert strongest([V, None, A, M]) is A
    assert strongest([None, None]) is None
    assert strongest([]) is None
