"""WebSocket sessions (ARCHITECTURE.md §9).

Protocol, JSON text frames:
- client → server, first message within 5 s: `{"type": "auth", "token": "<access token>"}`;
  `"token": null` is a signed-out visitor (public boards only);
- server → client: `{"type": "ready", ...}`, then event envelopes (`app.realtime.broker`);
- client → server: `{"type": "ping"}` every 20 s; server → client: `{"type": "pong"}`.

Close codes: 4400 bad message, 4401 not signed in, 4403 access lost, 4404 board not found,
4408 no ping in time, 1013 the client fell behind (reload the board and reconnect).
"""

import asyncio
import contextlib
import json
import logging
import time
import uuid
from collections.abc import Awaitable, Callable
from enum import IntEnum
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect
from redis.asyncio import Redis

from app.realtime import presence
from app.realtime.broker import server_message
from app.realtime.hub import Hub
from app.schemas.board import PresenceUser

logger = logging.getLogger(__name__)

MAX_MESSAGE_CHARS = 4096


class CloseCode(IntEnum):
    BAD_MESSAGE = 4400
    UNAUTHORIZED = 4401
    FORBIDDEN = 4403
    NOT_FOUND = 4404
    IDLE = 4408
    TRY_AGAIN_LATER = 1013


class SocketCloseError(Exception):
    def __init__(self, code: CloseCode, reason: str) -> None:
        super().__init__(reason)
        self.code = code
        self.reason = reason


async def receive_message(
    websocket: WebSocket, wait_seconds: float, *, timeout_code: CloseCode
) -> dict[str, Any]:
    """The next JSON object from the client; raises SocketCloseError or WebSocketDisconnect."""
    try:
        message = await asyncio.wait_for(websocket.receive(), wait_seconds)
    except TimeoutError:
        raise SocketCloseError(timeout_code, "No message in time") from None
    if message["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(message.get("code", 1000))
    text = message.get("text")
    if text is None:
        raise SocketCloseError(CloseCode.BAD_MESSAGE, "Text frames only")
    if len(text) > MAX_MESSAGE_CHARS:
        raise SocketCloseError(CloseCode.BAD_MESSAGE, "Message too large")
    try:
        data = json.loads(text)
    except ValueError:
        raise SocketCloseError(CloseCode.BAD_MESSAGE, "Invalid JSON") from None
    if not isinstance(data, dict) or not isinstance(data.get("type"), str):
        raise SocketCloseError(CloseCode.BAD_MESSAGE, "A message needs a type")
    return data


class Socket:
    """One client connection.

    The hub only puts messages into a bounded queue; a sender task writes them out, so a slow
    client never delays the others. A client that falls too far behind is closed with 1013.
    """

    def __init__(self, websocket: WebSocket, queue_size: int) -> None:
        self.websocket = websocket
        self.id = uuid.uuid4().hex
        self._queue: asyncio.Queue[str] = asyncio.Queue(queue_size)
        self._closed: asyncio.Future[SocketCloseError] = asyncio.get_running_loop().create_future()

    def deliver(self, message: str) -> None:
        if self._closed.done():
            return
        try:
            self._queue.put_nowait(message)
        except asyncio.QueueFull:
            self.close_soon(CloseCode.TRY_AGAIN_LATER, "Too many events; reload and reconnect")

    def send(self, type_: str, **data: Any) -> None:
        self.deliver(json.dumps({"type": type_, **data}, default=str, separators=(",", ":")))

    def close_soon(self, code: CloseCode, reason: str) -> None:
        if not self._closed.done():
            self._closed.set_result(SocketCloseError(code, reason))

    async def close(self, code: CloseCode, reason: str) -> None:
        with contextlib.suppress(RuntimeError, WebSocketDisconnect, OSError):
            await self.websocket.close(code=int(code), reason=reason)

    async def run(
        self,
        on_message: Callable[[dict[str, Any]], Awaitable[None]],
        after_send: Callable[[str], Awaitable[None]] | None,
        idle_timeout: float,
    ) -> None:
        """Serves the socket until the client leaves or the session is closed."""
        receiver = asyncio.create_task(self._receive(on_message, idle_timeout))
        sender = asyncio.create_task(self._send(after_send))
        tasks: set[asyncio.Future[Any]] = {receiver, sender, self._closed}
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in (receiver, sender):
                task.cancel()
            await asyncio.gather(receiver, sender, return_exceptions=True)

        closing: SocketCloseError | None = None
        if self._closed in done:
            closing = self._closed.result()
        else:
            finished = receiver if receiver in done else sender
            error = finished.exception()
            if isinstance(error, SocketCloseError):
                closing = error
            elif error is not None and not isinstance(error, WebSocketDisconnect | OSError):
                logger.error("Socket failed", exc_info=error)
                closing = SocketCloseError(CloseCode.TRY_AGAIN_LATER, "Server error")
        if closing is not None:
            await self.close(closing.code, closing.reason)

    async def _receive(
        self, on_message: Callable[[dict[str, Any]], Awaitable[None]], idle_timeout: float
    ) -> None:
        while True:
            message = await receive_message(
                self.websocket, idle_timeout, timeout_code=CloseCode.IDLE
            )
            await on_message(message)

    async def _send(self, after_send: Callable[[str], Awaitable[None]] | None) -> None:
        while True:
            message = await self._queue.get()
            await self.websocket.send_text(message)
            if after_send is not None:
                await after_send(message)


async def broadcast_presence(redis: Redis, hub: Hub, board_id: uuid.UUID) -> list[PresenceUser]:
    """Publishes `presence.update` when the set of people differs from the last one known."""
    users = await presence.online(redis, board_id)
    ids = frozenset(str(user.id) for user in users)
    channel = f"board:{board_id}"
    if hub.last_presence.get(channel) == ids:
        return users
    if channel in hub.channels:
        hub.last_presence[channel] = ids
    data = {"users": [user.model_dump(mode="json") for user in users]}
    await redis.publish(channel, server_message("presence.update", board_id, data))
    return users


class Recheck:
    """Rate limit of access checks done on pings."""

    def __init__(self, interval: float) -> None:
        self.interval = interval
        self._last = time.monotonic()

    def due(self) -> bool:
        if time.monotonic() - self._last < self.interval:
            return False
        self._last = time.monotonic()
        return True
