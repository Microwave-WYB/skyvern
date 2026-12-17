"""A viewer in control can give the page its own shape (a phone held upright gets a tall page); the agent gets its
configured size back when control is handed back or the viewer leaves. The screencast reports the page's viewport with
every frame, so what the page is told and what Chrome draws must agree."""

import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi import WebSocketDisconnect
from playwright.async_api import Page, async_playwright

from skyvern.config import settings
from skyvern.forge.sdk.routes.streaming import cdp_input
from tests.unit.conftest import requires_chromium

AGENT_SIZE = {"width": 1280, "height": 720}


class _InputSession:
    def __init__(self, page: Page) -> None:
        self.page = page

    async def get_session(self, *, force_refresh: bool = False) -> object:
        return object()

    async def browser_runs_on_macos(self, cdp_session: object) -> bool:
        return False


class _SizeProbingWebSocket:
    """Before handing over each message, records the size the page has and the size Chrome draws it at."""

    def __init__(self, page: Page, messages: list[dict]) -> None:
        self.page = page
        self.messages = [json.dumps(m) for m in messages]
        self.seen: list[tuple[dict | None, dict]] = []

    async def drawn_size(self) -> dict:
        cdp = await self.page.context.new_cdp_session(self.page)
        frames: asyncio.Queue[dict] = asyncio.Queue()
        cdp.on("Page.screencastFrame", frames.put_nowait)
        await cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 10})
        metadata = (await asyncio.wait_for(frames.get(), 10))["metadata"]
        await cdp.send("Page.stopScreencast")
        await cdp.detach()
        return {"width": metadata["deviceWidth"], "height": metadata["deviceHeight"]}

    async def receive_text(self) -> str:
        self.seen.append((self.page.viewport_size, await self.drawn_size()))
        if not self.messages:
            raise WebSocketDisconnect()
        return self.messages.pop(0)

    async def send_json(self, data: dict) -> None:
        pass

    async def close(self, code: int = 1000, reason: str = "") -> None:
        pass


@requires_chromium
@pytest.mark.asyncio
async def test_viewer_viewport_holds_only_while_the_viewer_is_in_control(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "BROWSER_WIDTH", AGENT_SIZE["width"])
    monkeypatch.setattr(settings, "BROWSER_HEIGHT", AGENT_SIZE["height"])
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        try:
            page = await (await browser.new_context(viewport=AGENT_SIZE)).new_page()
            await page.set_content("<p>hello</p>")
            websocket = _SizeProbingWebSocket(
                page,
                [
                    {"kind": "viewport", "width": 412, "height": 915},  # not in control: ignored
                    {"kind": "take-control"},
                    {"kind": "viewport", "width": 412, "height": 915},
                    {"kind": "viewport", "width": 100, "height": 9000},  # clamped
                    {"kind": "cede-control"},
                    {"kind": "take-control"},
                    {"kind": "viewport", "width": 600, "height": 800},
                    # then the viewer leaves while still in control
                ],
            )
            channel = SimpleNamespace(interactor="agent", client_id="c1", organization_id="org_1")

            await cdp_input._run_input_loop(websocket, channel, _InputSession(page), "browser_session_id", "pbs_test")

            portrait = {"width": 412, "height": 915}
            clamped = {"width": 320, "height": 2560}
            other = {"width": 600, "height": 800}
            expected = [AGENT_SIZE, AGENT_SIZE, AGENT_SIZE, portrait, clamped, AGENT_SIZE, AGENT_SIZE, other]
            assert [viewport for viewport, _ in websocket.seen] == expected
            assert [drawn for _, drawn in websocket.seen] == expected
            assert page.viewport_size == AGENT_SIZE
        finally:
            await browser.close()
