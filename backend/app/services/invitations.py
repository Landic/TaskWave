"""Workspace invitations: by email (single use, bound to the address) and by link."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import GoneError, NotFoundError, PermissionDeniedError
from app.core.security import generate_secret_token, hash_token
from app.models import Invitation, Role, User, Workspace, WorkspaceMember
from app.schemas.workspace import InvitationOut, InvitationPreview, MemberAddResult, WorkspaceRef
from app.services import emails
from app.services import notifications as notification_service
from app.services import workspaces as workspace_service
from app.services.authz import WorkspaceAccess, can_assign_role, load_workspace


def _now() -> datetime:
    return datetime.now(UTC)


def invitation_url(token: str) -> str:
    return f"/invite/{token}"


def to_out(invitation: Invitation, token: str | None = None) -> InvitationOut:
    return InvitationOut(
        id=invitation.id,
        workspace_id=invitation.workspace_id,
        email=invitation.email,
        role=invitation.role,
        expires_at=invitation.expires_at,
        created_at=invitation.created_at,
        token=token,
        url=invitation_url(token) if token else None,
    )


def _check_can_invite(access: WorkspaceAccess, role: Role) -> None:
    if access.workspace.is_personal:
        raise workspace_service.personal_workspace_error()
    if not can_assign_role(access.role, None, role):
        raise PermissionDeniedError("You cannot invite with a role higher than your own")


async def _create(
    db: AsyncSession, access: WorkspaceAccess, actor: User, role: Role, email: str | None
) -> tuple[Invitation, str]:
    if email is not None:
        # A new email invitation replaces older pending ones for the same address
        await db.execute(
            update(Invitation)
            .where(
                Invitation.workspace_id == access.workspace.id,
                Invitation.email == email,
                Invitation.accepted_at.is_(None),
                Invitation.revoked_at.is_(None),
            )
            .values(revoked_at=_now())
        )
    token = generate_secret_token()
    invitation = Invitation(
        workspace_id=access.workspace.id,
        email=email,
        token_hash=hash_token(token),
        role=role,
        expires_at=_now() + timedelta(days=get_settings().invitation_ttl_days),
        created_by=actor.id,
    )
    db.add(invitation)
    await db.flush()
    await db.refresh(invitation, ["created_at"])
    return invitation, token


async def create_link(
    db: AsyncSession, access: WorkspaceAccess, actor: User, role: Role
) -> InvitationOut:
    _check_can_invite(access, role)
    invitation, token = await _create(db, access, actor, role, email=None)
    await db.commit()
    return to_out(invitation, token)


async def invite_by_email(
    db: AsyncSession, access: WorkspaceAccess, actor: User, email: str, role: Role
) -> MemberAddResult:
    """An existing user joins right away; for anyone else an email invitation is created."""
    _check_can_invite(access, role)
    user = await db.scalar(select(User).where(User.email == email.lower()))
    if user is not None:
        member = await workspace_service.add_member(db, access.workspace.id, user, role)
        notification_service.notify(
            db,
            user_ids=[user.id],
            type_="workspace.added",
            actor=actor,
            payload={
                "workspace_id": str(access.workspace.id),
                "workspace_name": access.workspace.name,
                "role": role.value,
            },
        )
        await db.commit()
        return MemberAddResult(status="added", member=workspace_service.member_to_out(member))

    invitation, token = await _create(db, access, actor, role, email=email.lower())
    emails.send_after_commit(
        db,
        emails.invitation_email(
            to=email.lower(),
            inviter=actor.name,
            workspace=access.workspace.name,
            role=role.value,
            token=token,
            expires_at=invitation.expires_at,
        ),
    )
    await db.commit()
    return MemberAddResult(status="invited", invitation=to_out(invitation, token))


async def list_pending(db: AsyncSession, access: WorkspaceAccess) -> list[InvitationOut]:
    invitations = await db.scalars(
        select(Invitation)
        .where(
            Invitation.workspace_id == access.workspace.id,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at > _now(),
        )
        .order_by(Invitation.created_at.desc())
    )
    return [to_out(invitation) for invitation in invitations]


async def revoke(db: AsyncSession, access: WorkspaceAccess, invitation_id: uuid.UUID) -> None:
    invitation = await db.get(Invitation, invitation_id)
    if invitation is None or invitation.workspace_id != access.workspace.id:
        raise NotFoundError("Invitation not found", code="invitation_not_found")
    if invitation.revoked_at is None:
        invitation.revoked_at = _now()
    await db.commit()


async def _get_usable(db: AsyncSession, token: str, *, lock: bool = False) -> Invitation:
    query = select(Invitation).where(Invitation.token_hash == hash_token(token))
    if lock:
        query = query.with_for_update()
    invitation = await db.scalar(query)
    if invitation is None:
        raise NotFoundError("Invitation not found", code="invitation_not_found")
    if invitation.revoked_at is not None:
        raise GoneError("This invitation has been revoked", code="invitation_revoked")
    if invitation.accepted_at is not None:
        raise GoneError("This invitation has already been used", code="invitation_used")
    if invitation.expires_at <= _now():
        raise GoneError("This invitation has expired", code="invitation_expired")
    return invitation


async def preview(db: AsyncSession, token: str) -> InvitationPreview:
    invitation = await _get_usable(db, token)
    workspace = await load_workspace(db, invitation.workspace_id)
    inviter = await db.get(User, invitation.created_by) if invitation.created_by else None
    return InvitationPreview(
        workspace=WorkspaceRef(id=workspace.id, name=workspace.name),
        role=invitation.role,
        invited_by=inviter.name if inviter else None,
        email=invitation.email,
        expires_at=invitation.expires_at,
    )


async def _join(db: AsyncSession, invitation: Invitation, user: User) -> None:
    if invitation.email is not None:
        invitation.accepted_at = _now()
        invitation.accepted_by = user.id
    # Accepting while already a member keeps the current role
    if await db.get(WorkspaceMember, (invitation.workspace_id, user.id)) is None:
        await workspace_service.add_member(db, invitation.workspace_id, user, invitation.role)
        await _notify_managers(db, invitation, user)


async def _notify_managers(db: AsyncSession, invitation: Invitation, user: User) -> None:
    """Tells the workspace owners and admins that someone joined by invitation."""
    workspace = await load_workspace(db, invitation.workspace_id)
    managers = await db.scalars(
        select(WorkspaceMember.user_id).where(
            WorkspaceMember.workspace_id == workspace.id,
            WorkspaceMember.role.in_([Role.OWNER, Role.ADMIN]),
        )
    )
    notification_service.notify(
        db,
        user_ids=list(managers),
        type_="workspace.joined",
        actor=user,
        payload={
            "workspace_id": str(workspace.id),
            "workspace_name": workspace.name,
            "role": invitation.role.value,
        },
    )


async def accept(db: AsyncSession, token: str, user: User) -> Workspace:
    invitation = await _get_usable(db, token, lock=True)
    if invitation.email is not None and invitation.email != user.email:
        raise PermissionDeniedError(
            "This invitation was sent to a different email address",
            code="invitation_email_mismatch",
        )
    await _join(db, invitation, user)
    await db.commit()
    return await load_workspace(db, invitation.workspace_id)


async def accept_pending_for_new_user(db: AsyncSession, user: User) -> None:
    """At sign-up: join every workspace the address was invited to (no commit)."""
    invitations = await db.scalars(
        select(Invitation).where(
            Invitation.email == user.email,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at > _now(),
        )
    )
    for invitation in invitations.all():
        await _join(db, invitation, user)
