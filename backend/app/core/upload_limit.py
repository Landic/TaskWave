"""Stops oversized upload bodies while they stream in (before multipart parsing finishes).

The exact per-file limit is enforced by `store_upload`; this guard only bounds the request
body (file limit plus room for the multipart framing) so a huge upload cannot fill the disk.
"""

import json
import re
from collections.abc import Callable, Sequence

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import error_body

# Multipart boundaries and part headers
FRAMING_ALLOWANCE = 64 * 1024


class UploadLimitMiddleware:
    def __init__(self, app: ASGIApp, limits: Sequence[tuple[str, Callable[[], int]]]) -> None:
        self.app = app
        self.limits = [(re.compile(pattern), limit) for pattern, limit in limits]

    def _limit_for(self, path: str) -> int | None:
        for pattern, limit in self.limits:
            if pattern.fullmatch(path):
                return limit()
        return None

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH"):
            await self.app(scope, receive, send)
            return
        file_limit = self._limit_for(scope["path"])
        if file_limit is None:
            await self.app(scope, receive, send)
            return
        body_limit = file_limit + FRAMING_ALLOWANCE

        headers = dict(scope["headers"])
        length = headers.get(b"content-length")
        if length is not None and length.isdigit() and int(length) > body_limit:
            await _reject(send, file_limit)
            return

        received = 0
        exceeded = False
        started = False

        async def limited_receive() -> Message:
            nonlocal received, exceeded
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > body_limit:
                    exceeded = True
                    # End the body early: the parser fails and the app answers with an error
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message: Message) -> None:
            nonlocal started
            if exceeded:
                # Replace whatever error the app produced with a clear 413
                if message["type"] == "http.response.start" and not started:
                    started = True
                    await _reject(send, file_limit)
                return
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        await self.app(scope, limited_receive, guarded_send)


async def _reject(send: Send, file_limit: int) -> None:
    megabytes = file_limit / (1024 * 1024)
    body = json.dumps(
        error_body(
            "file_too_large",
            f"The file is larger than {megabytes:g} MB",
            {"max_bytes": file_limit},
        )
    ).encode()
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
                (b"connection", b"close"),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})
