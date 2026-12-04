"""WebSocket endpoints: `/ws/boards/{id}` (board events and presence), `/ws/me` (notifications).

See `app.realtime.socket` for the protocol and close codes.
"""

import contextlib
import json
import uuid
from typing import Any

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.api.deps import user_from_token
from app.core.config import get_settings
from app.core.db import SessionFactory, get_session_factory
from app.core.errors import AppError, NotFoundError, PermissionDeniedError, UnauthorizedError
from app.core.redis import get_redis
from app.models import User
from app.realtime import presence
from app.realtime.hub import Hub, get_hub
from app.realtime.socket import (
    CloseCode,
    Recheck,
    Socket,
    SocketCloseError,
    broadcast_presence,
    receive_message,
)
from app.services import authz
from app.services import notifications as notification_service
from app.services.authz import BoardAction

router = APIRouter(tags=["realtime"])

# Events after which an open board socket checks that its user still may see the board
_ACCESS_EVENTS = frozenset({"board.updated", "member.updated", "member.removed"})


def _check_origin(websocket: WebSocket) -> None:
    """Browsers always send Origin; other sites may not open sockets in the user's name."""
    origin = websocket.headers.get("origin")
    if origin is not None and origin not in get_settings().cors_origins:
        raise SocketCloseError(CloseCode.FORBIDDEN, "Origin not allowed")


async def _authenticate(
    websocket: WebSocket, sessions: SessionFactory, *, anonymous: bool
) -> User | None:
    message = await receive_message(
        websocket, get_settings().ws_auth_timeout_seconds, timeout_code=CloseCode.UNAUTHORIZED
    )
    if message["type"] != "auth":
        raise SocketCloseError(CloseCode.UNAUTHORIZED, "Authenticate first")
    token = message.get("token")
    if token is None:
        if anonymous:
            return None
        raise SocketCloseError(CloseCode.UNAUTHORIZED, "Sign in required")
    if not isinstance(token, str):
        raise SocketCloseError(CloseCode.BAD_MESSAGE, "The token must be a string")
    async with sessions() as db:
        try:
            return await user_from_token(db, token)
        except AppError:
            raise SocketCloseError(CloseCode.UNAUTHORIZED, "Invalid or expired token") from None


async def _check_board(
    sessions: SessionFactory, board_id: uuid.UUID, user: User | None, *, lost: bool = False
) -> None:
    """Raises SocketCloseError unless the user (or a visitor) may view the board."""
    async with sessions() as db:
        try:
            await authz.get_board_access(db, board_id, user, BoardAction.VIEW)
        except (NotFoundError, PermissionDeniedError, UnauthorizedError):
            if lost:
                raise SocketCloseError(
                    CloseCode.FORBIDDEN, "Access to the board was lost"
                ) from None
            if user is None:
                raise SocketCloseError(
                    CloseCode.UNAUTHORIZED, "Sign in to open this board"
                ) from None
            raise SocketCloseError(CloseCode.NOT_FOUND, "Board not found") from None


async def _open(websocket: WebSocket) -> Socket:
    await websocket.accept()
    return Socket(websocket, get_settings().ws_queue_size)


@router.websocket("/ws/boards/{board_id}")
async def board_socket(
    websocket: WebSocket,
    board_id: uuid.UUID,
    sessions: SessionFactory = Depends(get_session_factory),
    redis: Redis = Depends(get_redis),
    hub: Hub = Depends(get_hub),
) -> None:
    settings = get_settings()
    socket = await _open(websocket)
    try:
        _check_origin(websocket)
        user = await _authenticate(websocket, sessions, anonymous=True)
        await _check_board(sessions, board_id, user)
    except SocketCloseError as closed:
        await socket.close(closed.code, closed.reason)
        return
    except WebSocketDisconnect:
        return

    channel = f"board:{board_id}"
    recheck = Recheck(settings.ws_access_recheck_seconds)

    async def check_access() -> None:
        try:
            await _check_board(sessions, board_id, user, lost=True)
        except SocketCloseError as closed:
            socket.close_soon(closed.code, closed.reason)

    async def on_message(message: dict[str, Any]) -> None:
        if message["type"] != "ping":
            return
        if recheck.due():
            await check_access()
        if user is not None:
            await presence.touch(redis, board_id, socket.id, user)
            await broadcast_presence(redis, hub, board_id)
        socket.send("pong")

    async def after_send(message: str) -> None:
        type_ = json.loads(message).get("type")
        if type_ == "board.deleted":
            socket.close_soon(CloseCode.NOT_FOUND, "The board was deleted")
        elif type_ in _ACCESS_EVENTS:
            await check_access()

    await hub.subscribe(channel, socket)
    try:
        if user is not None:
            await presence.touch(redis, board_id, socket.id, user)
        # "ready" goes first; the presence update this join causes follows it
        users = await presence.online(redis, board_id)
        socket.send(
            "ready",
            board_id=str(board_id),
            data={"users": [item.model_dump(mode="json") for item in users]},
        )
        await broadcast_presence(redis, hub, board_id)
        await socket.run(on_message, after_send, settings.ws_idle_timeout_seconds)
    finally:
        await hub.unsubscribe(channel, socket)
        if user is not None:
            with contextlib.suppress(RedisError, OSError):
                await presence.leave(redis, board_id, socket.id)
                await broadcast_presence(redis, hub, board_id)


@router.websocket("/ws/me")
async def user_socket(
    websocket: WebSocket,
    sessions: SessionFactory = Depends(get_session_factory),
    hub: Hub = Depends(get_hub),
) -> None:
    """Notifications of the signed-in user (`notification.created`, `notification.read`)."""
    settings = get_settings()
    socket = await _open(websocket)
    try:
        _check_origin(websocket)
        user = await _authenticate(websocket, sessions, anonymous=False)
    except SocketCloseError as closed:
        await socket.close(closed.code, closed.reason)
        return
    except WebSocketDisconnect:
        return
    assert user is not None  # noqa: S101 - anonymous=False never returns None

    async def on_message(message: dict[str, Any]) -> None:
        if message["type"] == "ping":
            socket.send("pong")

    channel = f"user:{user.id}"
    await hub.subscribe(channel, socket)
    try:
        async with sessions() as db:
            unread = await notification_service.unread_count(db, user.id)
        socket.send("ready", data={"unread_count": unread})
        await socket.run(on_message, None, settings.ws_idle_timeout_seconds)
    finally:
        await hub.unsubscribe(channel, socket)
