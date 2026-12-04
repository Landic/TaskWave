"""Card attachments (FR-CRD-07): upload, list, download, delete, image cover."""

import uuid
from datetime import UTC, datetime

from fastapi import Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ConflictError, PermissionDeniedError
from app.core.events import add_event
from app.models import Attachment, User
from app.schemas.attachment import AttachmentOut
from app.services import activity
from app.services.authz import (
    AttachmentAccess,
    BoardAction,
    CardAccess,
    attachment_not_found,
    can_board,
    get_attachment_access,
)
from app.services.cards import attachment_out, card_attachments, emit_card_updated
from app.storage import get_storage
from app.storage.cleanup import delete_after_commit
from app.storage.uploads import ATTACHMENT_TYPES, store_upload
from app.storage.urls import verify_attachment_signature


async def list_for_card(db: AsyncSession, card_id: uuid.UUID) -> list[AttachmentOut]:
    return await card_attachments(db, card_id)


async def upload(
    db: AsyncSession, access: CardAccess, user: User, file: UploadFile
) -> AttachmentOut:
    card = access.card
    settings = get_settings()
    count = await db.scalar(
        select(func.count()).select_from(Attachment).where(Attachment.card_id == card.id)
    )
    if (count or 0) >= settings.max_attachments_per_card:
        raise ConflictError(
            f"A card can have at most {settings.max_attachments_per_card} attachments",
            code="too_many_attachments",
        )
    storage = get_storage()
    stored = await store_upload(
        storage,
        file,
        key_prefix=f"attachments/{card.id.hex}",
        allowed=ATTACHMENT_TYPES,
        max_bytes=settings.max_attachment_bytes,
    )
    try:
        attachment = Attachment(
            card_id=card.id,
            filename=stored.filename,
            file_path=stored.key,
            size=stored.size,
            content_type=stored.file_type.content_type,
            uploaded_by=user.id,
            created_at=datetime.now(UTC),
        )
        db.add(attachment)
        await db.flush()
        activity.record(
            db,
            board_id=card.board_id,
            card_id=card.id,
            user=user,
            action="attachment.added",
            payload={"card": card.title, "filename": attachment.filename},
        )
        out = attachment_out(attachment, user)
        add_event(
            db,
            "attachment.created",
            card.board_id,
            user.id,
            {"attachment": out.model_dump(mode="json")},
        )
        await emit_card_updated(db, card, user)
        await db.commit()
    except BaseException:
        # The row was not saved: the file must not stay behind
        await storage.delete(stored.key)
        raise
    return out


async def delete(db: AsyncSession, access: AttachmentAccess, user: User) -> None:
    """The uploader deletes their file; admins and owners delete anyone's (moderation)."""
    attachment, card = access.attachment, access.card
    if attachment.uploaded_by != user.id and not can_board(access.board.role, BoardAction.MODERATE):
        raise PermissionDeniedError(
            "You cannot delete this attachment", code="not_attachment_uploader"
        )
    clears_cover = card.cover_attachment_id == attachment.id
    if clears_cover:
        card.cover_attachment_id = None
    activity.record(
        db,
        board_id=card.board_id,
        card_id=card.id,
        user=user,
        action="attachment.deleted",
        payload={"card": card.title, "filename": attachment.filename},
    )
    add_event(
        db,
        "attachment.deleted",
        card.board_id,
        user.id,
        {"attachment_id": str(attachment.id), "card_id": str(card.id)},
    )
    delete_after_commit(db, [attachment.file_path])
    await db.delete(attachment)
    await db.flush()
    if clears_cover:
        await db.refresh(card)  # updated_at is set by the database
    await emit_card_updated(db, card, user)
    await db.commit()


async def download(
    db: AsyncSession,
    attachment_id: uuid.UUID,
    user: User | None,
    *,
    expires: int | None,
    signature: str | None,
) -> Response:
    """With a valid signed link no sign-in is needed; otherwise the board must be visible."""
    attachment = await db.get(Attachment, attachment_id)
    if attachment is None:
        raise attachment_not_found()
    signed = (
        expires is not None
        and signature is not None
        and verify_attachment_signature(attachment.id, expires, signature)
    )
    if not signed:
        await get_attachment_access(db, attachment.id, user, BoardAction.VIEW)
    is_image = attachment.content_type.startswith("image/")
    return get_storage().response(
        attachment.file_path,
        filename=attachment.filename,
        content_type=attachment.content_type,
        inline=is_image,
        headers={"Cache-Control": "private, max-age=86400"},
    )
