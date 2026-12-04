"""Receiving uploads: an allow-list of types checked against the file signature, a size limit
enforced while streaming, and a safe display name."""

import codecs
import re
import unicodedata
import uuid
from collections.abc import AsyncIterator, Callable, Mapping
from dataclasses import dataclass

from fastapi import UploadFile

from app.core.errors import AppError, PayloadTooLargeError, UnsupportedMediaTypeError
from app.storage import StorageBackend

CHUNK_SIZE = 64 * 1024


def _starts(*prefixes: bytes) -> Callable[[bytes], bool]:
    return lambda head: head.startswith(prefixes)


def _webp(head: bytes) -> bool:
    return head[:4] == b"RIFF" and head[8:12] == b"WEBP"


def _text(head: bytes) -> bool:
    """UTF-8 text without NUL bytes (a multi-byte character may be cut at the chunk end)."""
    if b"\x00" in head:
        return False
    try:
        codecs.getincrementaldecoder("utf-8")().decode(head, final=False)
    except UnicodeDecodeError:
        return False
    return True


@dataclass(frozen=True, slots=True)
class FileType:
    content_type: str
    matches: Callable[[bytes], bool]

    @property
    def is_image(self) -> bool:
        return self.content_type.startswith("image/")


_PNG = FileType("image/png", _starts(b"\x89PNG\r\n\x1a\n"))
_JPEG = FileType("image/jpeg", _starts(b"\xff\xd8\xff"))
_GIF = FileType("image/gif", _starts(b"GIF87a", b"GIF89a"))
_WEBP = FileType("image/webp", _webp)
_ZIP = _starts(b"PK\x03\x04", b"PK\x05\x06")
_OLE = _starts(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")

IMAGE_TYPES: Mapping[str, FileType] = {
    ".png": _PNG,
    ".jpg": _JPEG,
    ".jpeg": _JPEG,
    ".gif": _GIF,
    ".webp": _WEBP,
}

# SVG and HTML are not accepted: a browser could run scripts from them
ATTACHMENT_TYPES: Mapping[str, FileType] = {
    **IMAGE_TYPES,
    ".pdf": FileType("application/pdf", _starts(b"%PDF-")),
    ".txt": FileType("text/plain; charset=utf-8", _text),
    ".md": FileType("text/markdown; charset=utf-8", _text),
    ".csv": FileType("text/csv; charset=utf-8", _text),
    ".json": FileType("application/json", _text),
    ".log": FileType("text/plain; charset=utf-8", _text),
    ".zip": FileType("application/zip", _ZIP),
    ".docx": FileType(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document", _ZIP
    ),
    ".xlsx": FileType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", _ZIP),
    ".pptx": FileType(
        "application/vnd.openxmlformats-officedocument.presentationml.presentation", _ZIP
    ),
    ".odt": FileType("application/vnd.oasis.opendocument.text", _ZIP),
    ".ods": FileType("application/vnd.oasis.opendocument.spreadsheet", _ZIP),
    ".doc": FileType("application/msword", _OLE),
    ".xls": FileType("application/vnd.ms-excel", _OLE),
    ".ppt": FileType("application/vnd.ms-powerpoint", _OLE),
    ".rar": FileType("application/vnd.rar", _starts(b"Rar!\x1a\x07")),
    ".7z": FileType("application/x-7z-compressed", _starts(b"7z\xbc\xaf\x27\x1c")),
}

_UNSAFE = re.compile(r"[\x00-\x1f\x7f<>:\"/\\|?*]")


def safe_filename(name: str | None) -> str:
    """A display name: the last path segment, without control or reserved characters."""
    name = unicodedata.normalize("NFC", name or "")
    name = re.split(r"[/\\]", name)[-1]
    name = _UNSAFE.sub("_", name).strip(" .")
    if len(name) > 255:
        stem, dot, ext = name.rpartition(".")
        name = f"{stem[: 254 - len(ext)]}.{ext}" if dot and len(ext) <= 10 else name[:255]
    return name or "file"


def extension(filename: str) -> str:
    _, dot, ext = filename.rpartition(".")
    return f".{ext.lower()}" if dot and ext else ""


@dataclass(frozen=True, slots=True)
class StoredFile:
    key: str
    filename: str
    size: int
    file_type: FileType


def too_large(limit: int) -> PayloadTooLargeError:
    megabytes = limit / (1024 * 1024)
    return PayloadTooLargeError(
        f"The file is larger than {megabytes:g} MB", details={"max_bytes": limit}
    )


async def store_upload(
    storage: StorageBackend,
    upload: UploadFile,
    *,
    key_prefix: str,
    allowed: Mapping[str, FileType],
    max_bytes: int,
    keep_extension: bool = False,
) -> StoredFile:
    """Validates and stores the upload; raises 413/415/400 and leaves nothing behind."""
    filename = safe_filename(upload.filename)
    ext = extension(filename)
    file_type = allowed.get(ext)
    if file_type is None:
        raise UnsupportedMediaTypeError(
            details={"allowed": sorted(allowed)},
        )
    if upload.size is not None and upload.size > max_bytes:
        raise too_large(max_bytes)

    head = await upload.read(CHUNK_SIZE)
    if not head:
        raise AppError("The file is empty", code="empty_file")
    if not file_type.matches(head):
        raise UnsupportedMediaTypeError(
            "The file content does not match its type", code="file_type_mismatch"
        )

    size = 0

    async def chunks() -> AsyncIterator[bytes]:
        nonlocal size
        chunk = head
        while chunk:
            size += len(chunk)
            if size > max_bytes:
                raise too_large(max_bytes)
            yield chunk
            chunk = await upload.read(CHUNK_SIZE)

    suffix = ext if keep_extension else ""
    key = f"{key_prefix}/{uuid.uuid4().hex}{suffix}"
    await storage.write(key, chunks())
    return StoredFile(key=key, filename=filename, size=size, file_type=file_type)
