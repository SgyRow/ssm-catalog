import asyncio
import contextlib
import json
from uuid import UUID

from fastapi import APIRouter, WebSocket
from fastapi.security import SecurityScopes
from starlette.websockets import WebSocketDisconnect
from sqlalchemy import func, select

from papermerge.core.db.engine import AsyncSessionLocal
from papermerge.core.features.auth import extract_token_data
from papermerge.core.features.auth.dev_session import (
    requested_dev_username_from_ws,
    resolve_dev_bypass_user,
)
from papermerge.core.features.library_ts.db import orm as lib_orm
from papermerge.core.config import get_settings

router = APIRouter()
settings = get_settings()


async def resolve_ws_user_id(
    token: str | None, dev_username: str | None = None
) -> UUID | None:
    if token:
        token_data = extract_token_data(token)
        if token_data and token_data.user_id:
            return UUID(token_data.user_id)

    if settings.papermerge__dev__auth_bypass_enabled:
        async with AsyncSessionLocal() as db_session:
            user = await resolve_dev_bypass_user(
                db_session, dev_username, SecurityScopes()
            )
            return UUID(str(user.id))
    return None


async def _until_disconnect(websocket: WebSocket) -> None:
    """Block until the client goes away.

    A closed browser tab is invisible to a loop that only sleeps and queries
    the database: Starlette raises WebSocketDisconnect on the next receive or
    send, not during sleep. One abandoned socket per folder view used to poll
    Postgres every two seconds until the process was restarted.
    """
    try:
        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                return
    except WebSocketDisconnect:
        return


async def stream_notification_updates(
    websocket: WebSocket,
    user_id: UUID,
    *,
    last_marker: tuple[int, str] | None = None,
    poll_interval: float = 2.0,
) -> None:
    if last_marker is None:
        last_marker = await notifications_marker(user_id)
    watcher = asyncio.create_task(
        _until_disconnect(websocket), name="ws-disconnect"
    )
    try:
        while True:
            try:
                # shield: a timeout must not cancel the receive waiting for
                # the close frame.
                await asyncio.wait_for(asyncio.shield(watcher), timeout=poll_interval)
                return
            except asyncio.TimeoutError:
                pass
            if watcher.done():
                return
            current_marker = await notifications_marker(user_id)
            if current_marker != last_marker:
                last_marker = current_marker
                await websocket.send_text(
                    json.dumps({"type": "notifications_updated", "payload": {}})
                )
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await websocket.close()
        except Exception:
            pass
    finally:
        watcher.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await watcher


async def notifications_marker(user_id: UUID) -> tuple[int, str]:
    async with AsyncSessionLocal() as db_session:
        row = (
            await db_session.execute(
                select(
                    func.count(lib_orm.UserNotification.id),
                    func.max(lib_orm.UserNotification.created_at),
                ).where(lib_orm.UserNotification.user_id == user_id)
            )
        ).one()
        max_created = row[1].isoformat() if row[1] else ""
        return int(row[0] or 0), max_created


def access_token_from_websocket(websocket: WebSocket) -> str | None:
    """Cookie is sent on the upgrade; the query token is a legacy fallback.

    Browsers cannot set Authorization on WebSocket, and putting the JWT in
    the URL leaks it into logs and the console when the handshake fails.
    """
    query_token = (websocket.query_params.get("token") or "").strip()
    if query_token:
        return query_token
    header = (websocket.headers.get("authorization") or "").strip()
    if header.lower().startswith("bearer "):
        bearer = header[7:].strip()
        if bearer:
            return bearer
    return (websocket.cookies.get("access_token") or "").strip() or None


@router.websocket("/ws")
async def ws_notifications(websocket: WebSocket):
    user_id = await resolve_ws_user_id(
        access_token_from_websocket(websocket),
        requested_dev_username_from_ws(websocket),
    )
    if not user_id:
        await websocket.close(code=1008)
        return

    await websocket.accept()
    last_marker = await notifications_marker(user_id)
    try:
        await websocket.send_text(
            json.dumps({"type": "connected", "payload": {"notifications": True}})
        )
    except WebSocketDisconnect:
        return

    await stream_notification_updates(
        websocket, user_id, last_marker=last_marker
    )
