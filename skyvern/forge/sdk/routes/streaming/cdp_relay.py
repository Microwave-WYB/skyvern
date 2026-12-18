"""A CDP relay for outside drivers of a browser session.

An outside driver (the MCP browser tools on the host, a Playwright script, any CDP client) connects to
`/v1/browser_sessions/<id>/cdp` with the API key in an `x-api-key` header, the way it would connect to the browser,
and the relay passes the protocol through both ways. Sessions report this address when
`BROWSER_CDP_RELAY_BASE_URL` is set, so a driver needs no change to come through here.

A self-hosted deployment runs its browsers inside the API's container, where each session's Chrome listens on
127.0.0.1 only (Chrome ignores `--remote-debugging-address`), so the address a session holds is reachable from this
process and nowhere else. The relay is the way a driver on another machine or on the host reaches it.
"""

from __future__ import annotations

import asyncio
import contextlib

import structlog
import websockets
from fastapi import HTTPException, WebSocket, WebSocketDisconnect
from websockets.asyncio.client import ClientConnection

from skyvern.forge import app
from skyvern.forge.sdk.routes.routers import base_router
from skyvern.forge.sdk.services.org_auth_service import get_current_org

LOG = structlog.get_logger()


async def _authenticated_org(websocket: WebSocket) -> str | None:
    try:
        organization = await get_current_org(
            x_api_key=websocket.headers.get("x-api-key"),
            authorization=websocket.headers.get("authorization"),
        )
    except HTTPException:
        return None
    return organization.organization_id or None


async def _driver_to_browser(websocket: WebSocket, browser: ClientConnection) -> None:
    while True:
        message = await websocket.receive()
        if message["type"] == "websocket.disconnect":
            return
        text = message.get("text")
        if text is None:
            if message.get("bytes") is not None:
                await browser.send(message["bytes"])
            continue
        await browser.send(text)


async def _browser_to_driver(websocket: WebSocket, browser: ClientConnection) -> None:
    async for message in browser:
        if isinstance(message, str):
            await websocket.send_text(message)
        else:
            await websocket.send_bytes(message)


@base_router.websocket("/browser_sessions/{browser_session_id}/cdp")
async def browser_session_cdp_relay(websocket: WebSocket, browser_session_id: str) -> None:
    organization_id = await _authenticated_org(websocket)
    if organization_id is None:
        await websocket.close(code=1008, reason="invalid credentials")
        return
    session = await app.DATABASE.browser_sessions.get_persistent_browser_session(browser_session_id, organization_id)
    if session is None or session.completed_at is not None or not session.browser_address:
        await websocket.close(code=1008, reason="no running browser session with that id")
        return

    await websocket.accept()
    log = LOG.bind(browser_session_id=browser_session_id)
    try:
        async with websockets.connect(session.browser_address, max_size=None, ping_interval=None) as browser:
            log.info("CDP relay: driver connected")
            pumps = [
                asyncio.create_task(_driver_to_browser(websocket, browser)),
                asyncio.create_task(_browser_to_driver(websocket, browser)),
            ]
            try:
                done, _ = await asyncio.wait(pumps, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    error = None if task.cancelled() else task.exception()
                    if error is not None and not isinstance(error, (WebSocketDisconnect, websockets.ConnectionClosed)):
                        log.warning("CDP relay ended on an error", error=repr(error))
            finally:
                for task in pumps:
                    task.cancel()
                await asyncio.gather(*pumps, return_exceptions=True)
    except (OSError, websockets.InvalidHandshake) as error:
        log.warning("CDP relay could not reach the browser", error=repr(error))
    finally:
        log.info("CDP relay: driver disconnected")
        with contextlib.suppress(Exception):
            await websocket.close()
