from enum import StrEnum

from sqlalchemy import Enum


class Role(StrEnum):
    """Role in a workspace or on a board (see ARCHITECTURE.md §6)."""

    OWNER = "owner"
    ADMIN = "admin"
    MEMBER = "member"
    VIEWER = "viewer"

    @property
    def rank(self) -> int:
        return _RANK[self]

    def at_least(self, minimum: "Role") -> bool:
        return self.rank >= minimum.rank


_RANK = {Role.VIEWER: 1, Role.MEMBER: 2, Role.ADMIN: 3, Role.OWNER: 4}

# One PostgreSQL enum type shared by workspace members, board members and invitations
RoleType = Enum(
    Role,
    name="member_role",
    values_callable=lambda roles: [role.value for role in roles],
)
