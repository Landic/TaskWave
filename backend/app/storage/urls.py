"""Signed download links: `<img>` and `<a download>` cannot send the bearer token.

A link is valid for one to two days and stays the same within a UTC day, so browsers can
cache images. Anyone holding the link can download the file until it expires.
"""

import hashlib
import hmac
import time
import uuid

from app.core.config import get_settings

DAY = 24 * 60 * 60


def _signature(attachment_id: uuid.UUID, expires: int) -> str:
    secret = get_settings().jwt_secret.encode()
    message = f"attachment:{attachment_id}:{expires}".encode()
    return hmac.new(secret, message, hashlib.sha256).hexdigest()[:32]


def attachment_url(attachment_id: uuid.UUID, *, now: float | None = None) -> str:
    current = int(now if now is not None else time.time())
    expires = (current // DAY + 2) * DAY
    signature = _signature(attachment_id, expires)
    return f"/api/v1/attachments/{attachment_id}/download?expires={expires}&sig={signature}"


def verify_attachment_signature(
    attachment_id: uuid.UUID, expires: int, signature: str, *, now: float | None = None
) -> bool:
    current = now if now is not None else time.time()
    if expires <= current:
        return False
    return hmac.compare_digest(_signature(attachment_id, expires), signature)
