"""A phone viewer can give a session's pages its own shape while no run occupies the session, so an agent's steps
never see the viewport change under them. The screencast reports the page's viewport with every frame and input is
mapped by it, so what the page is told and what Chrome draws must agree."""

import asyncio
import json
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import WebSocketDisconnect
from playwright.async_api import BrowserContext, Page, async_playwright

from skyvern.config import settings
from skyvern.forge import app
from skyvern.forge.sdk.cache.local import LocalCache
from skyvern.forge.sdk.routes.streaming import cdp_input
from skyvern.webeye.viewer_viewport import Size, ViewerViewports
from tests.unit.conftest import requires_chromium

AGENT = {"width": 1280, "height": 720}
PHONE = {"width": 412, "height": 815}


async def drawn_size(page: Page) -> dict:
    cdp = await page.context.new_cdp_session(page)
    frames: asyncio.Queue[dict] = asyncio.Queue()
    cdp.on("Page.screencastFrame", frames.put_nowait)
    await cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 10})
    metadata = (await asyncio.wait_for(frames.get(), 10))["metadata"]
    await cdp.send("Page.stopScreencast")
    await cdp.detach()
    return {"width": metadata["deviceWidth"], "height": metadata["deviceHeight"]}


async def sizes(page: Page) -> tuple[dict | None, dict]:
    return page.viewport_size, await drawn_size(page)


@pytest.fixture
def agent_size(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "BROWSER_WIDTH", AGENT["width"])
    monkeypatch.setattr(settings, "BROWSER_HEIGHT", AGENT["height"])


@pytest_asyncio.fixture
async def context():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        try:
            yield await browser.new_context(viewport=AGENT)
        finally:
            await browser.close()


class _Occupancy:
    def __init__(self) -> None:
        self.occupied = False

    async def __call__(self) -> bool:
        return self.occupied


@requires_chromium
@pytest.mark.asyncio
@pytest.mark.usefixtures("agent_size")
async def test_a_watching_phone_shapes_an_idle_session_and_a_run_takes_it_back(context: BrowserContext) -> None:
    page = await context.new_page()
    await page.set_content("<p>hello</p>")
    viewports, occupancy = ViewerViewports(), _Occupancy()

    await viewports.ask("pbs_1", context, occupancy, "phone", Size(**PHONE))
    assert await sizes(page) == (PHONE, PHONE)

    # A run occupies the session: the pages are back at the agent's size before it touches them.
    occupancy.occupied = True
    await viewports.occupancy_changed("pbs_1", occupied=True)
    assert await sizes(page) == (AGENT, AGENT)
    # and a phone asking again while the run holds the session changes nothing
    await viewports.ask("pbs_1", context, occupancy, "phone", Size(**PHONE))
    assert await sizes(page) == (AGENT, AGENT)

    # The run lets go: the phone's shape comes back.
    occupancy.occupied = False
    await viewports.occupancy_changed("pbs_1", occupied=False)
    assert await sizes(page) == (PHONE, PHONE)

    # Pages opened meanwhile take the shape too.
    other = await context.new_page()
    await other.set_content("<p>new tab</p>")
    await asyncio.sleep(0.2)
    assert await sizes(other) == (PHONE, PHONE)

    await viewports.leave("pbs_1", "phone")
    assert [await sizes(p) for p in (page, other)] == [(AGENT, AGENT), (AGENT, AGENT)]


@requires_chromium
@pytest.mark.asyncio
@pytest.mark.usefixtures("agent_size")
async def test_whoever_holds_control_decides(context: BrowserContext) -> None:
    page = await context.new_page()
    await page.set_content("<p>hello</p>")
    viewports, occupancy = ViewerViewports(), _Occupancy()

    await viewports.ask("pbs_1", context, occupancy, "phone", Size(**PHONE))
    # A desktop viewer takes control without asking for a size: the page is the configured size for it.
    await viewports.control("pbs_1", "desktop", True)
    assert page.viewport_size == AGENT
    await viewports.control("pbs_1", "desktop", False)
    assert page.viewport_size == PHONE
    # The phone takes control itself.
    await viewports.control("pbs_1", "phone", True)
    assert page.viewport_size == PHONE


@requires_chromium
@pytest.mark.asyncio
@pytest.mark.usefixtures("agent_size")
async def test_a_viewer_in_control_hands_the_configured_size_back(context: BrowserContext) -> None:
    page = await context.new_page()
    await page.set_content("<p>hello</p>")
    viewports, occupancy = ViewerViewports(), _Occupancy()

    # A desktop viewer in control gives the page the shape of its pane, so the page fills the screen it is
    # watched in.
    await viewports.control("pbs_1", "desktop", True)
    await viewports.ask("pbs_1", context, occupancy, "desktop", Size(**PHONE))
    assert page.viewport_size == PHONE
    # Handing control back returns the page to the size the agent works at.
    await viewports.control("pbs_1", "desktop", False)
    assert page.viewport_size == AGENT

    # A phone that fits the page while only watching keeps its shape through control it takes and hands back.
    await viewports.ask("pbs_1", context, occupancy, "phone", Size(**PHONE))
    assert page.viewport_size == PHONE
    await viewports.control("pbs_1", "phone", True)
    await viewports.control("pbs_1", "phone", False)
    assert page.viewport_size == PHONE
    # Leaving hands the configured size back.
    await viewports.leave("pbs_1", "phone")
    assert page.viewport_size == AGENT


class _InputSession:
    def __init__(self, page: Page) -> None:
        self.page = page
        self.browser_state = SimpleNamespace(browser_context=page.context)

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

    async def receive_text(self) -> str:
        self.seen.append(await sizes(self.page))
        if not self.messages:
            raise WebSocketDisconnect()
        return self.messages.pop(0)

    async def send_json(self, data: dict) -> None:
        pass

    async def close(self, code: int = 1000, reason: str = "") -> None:
        pass


@requires_chromium
@pytest.mark.asyncio
@pytest.mark.usefixtures("agent_size")
async def test_the_input_channel_passes_a_viewers_space_on(
    context: BrowserContext, monkeypatch: pytest.MonkeyPatch
) -> None:
    occupancy = _Occupancy()
    monkeypatch.setattr(app, "CACHE", LocalCache())
    monkeypatch.setattr(cdp_input, "viewer_viewports", ViewerViewports())
    monkeypatch.setattr(cdp_input, "_occupancy_check", lambda _session_id, _organization_id: occupancy)
    page = await context.new_page()
    await page.set_content("<p>hello</p>")
    websocket = _SizeProbingWebSocket(
        page,
        [
            {"kind": "viewport", "width": 412, "height": 815},  # watching
            {"kind": "take-control"},
            {"kind": "viewport", "width": 100, "height": 9000},  # clamped
            {"kind": "cede-control"},
            # then the viewer leaves
        ],
    )
    channel = SimpleNamespace(interactor="agent", client_id="c1", organization_id="org_1")

    await cdp_input._run_input_loop(
        websocket, channel, _InputSession(page), "browser_session_id", "pbs_1", controlled_browser_session_id="pbs_1"
    )

    clamped = {"width": 320, "height": 2560}
    expected = [AGENT, PHONE, PHONE, clamped, clamped]
    assert websocket.seen == [(size, size) for size in expected]
    assert await sizes(page) == (AGENT, AGENT)
