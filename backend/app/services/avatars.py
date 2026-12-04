"""Profile pictures (FR-AUTH-07): images up to 2 MB, served by an unguessable URL."""

import re
import uuid

from fastapi import Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import User
from app.schemas.user import UserOut
from app.storage import file_not_found, get_storage
from app.storage.cleanup import delete_after_commit
from app.storage.uploads import IMAGE_TYPES, extension, store_upload

URL_PREFIX = "/api/v1/avatars/"
FILENAME = re.compile(r"^[0-9a-f]{32}\.(png|jpg|jpeg|gif|webp)$")


def _key_of(avatar_url: str | None) -> str | None:
    """The storage key of an uploaded avatar (other URLs are not ours to delete)."""
    if avatar_url and avatar_url.startswith(URL_PREFIX):
        return "avatars/" + avatar_url.removeprefix(URL_PREFIX)
    return None


async def upload(db: AsyncSession, user: User, file: UploadFile) -> UserOut:
    storage = get_storage()
    stored = await store_upload(
        storage,
        file,
        key_prefix=f"avatars/{user.id.hex}",
        allowed=IMAGE_TYPES,
        max_bytes=get_settings().max_avatar_bytes,
        keep_extension=True,
    )
    old_key = _key_of(user.avatar_url)
    try:
        user.avatar_url = URL_PREFIX + stored.key.removeprefix("avatars/")
        if old_key:
            delete_after_commit(db, [old_key])
        await db.commit()
    except BaseException:
        await storage.delete(stored.key)
        raise
    return UserOut.model_validate(user)


async def remove(db: AsyncSession, user: User) -> UserOut:
    old_key = _key_of(user.avatar_url)
    user.avatar_url = None
    if old_key:
        delete_after_commit(db, [old_key])
    await db.commit()
    return UserOut.model_validate(user)


def serve(user_id: uuid.UUID, filename: str) -> Response:
    if not FILENAME.fullmatch(filename):
        raise file_not_found()
    file_type = IMAGE_TYPES[extension(filename)]
    return get_storage().response(
        f"avatars/{user_id.hex}/{filename}",
        filename=filename,
        content_type=file_type.content_type,
        inline=True,
        # The name changes with every upload
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )
