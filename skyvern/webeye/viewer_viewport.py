"""The shape a phone viewer asks a browser session's pages to take.

A viewer's live view sends the size of the space it has (cdp_input `viewport`). The session's pages take that size
only while no run occupies the session: an agent's steps must never see the viewport change between a screenshot and
the click computed from it. The session manager reports occupancy changes here before a run uses the browser, and
the pages go back to the configured size then.

Among the viewers of an unoccupied session, one in control decides: its size if it sent one, the configured size if
it did not. With nobody in control, the size of the latest viewer that asked while only watching holds: a phone that
fits the page to its screen keeps it while it watches, while a viewer that only asked for the pane it has while
holding control (a desktop live view) hands the pages back to the configured size the agent works at when it lets go.
Pages opened while a size holds take it too. Sizes go through Playwright, so `page.viewport_size`, which the screencast reports
with every frame and the input channel maps coordinates by, stays true.

Process-local: it reaches only browsers this server process drives, which is where a live view can reach them.
"""

from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import typing as t

import structlog
from playwright.async_api import BrowserContext, Page

from skyvern.config import settings

LOG = structlog.get_logger()

MIN_SIDE = 320
MAX_SIDE = 2560


@dataclasses.dataclass(frozen=True)
class Size:
    width: int
    height: int

    @classmethod
    def requested(cls, width: object, height: object) -> Size | None:
        if not isinstance(width, (int, float)) or not isinstance(height, (int, float)):
            return None
        return cls(_clamp(width), _clamp(height))


def _clamp(side: float) -> int:
    return int(min(MAX_SIDE, max(MIN_SIDE, side)))


def configured_size() -> Size:
    return Size(settings.BROWSER_WIDTH, settings.BROWSER_HEIGHT)


@dataclasses.dataclass
class _Viewer:
    size: Size | None = None
    controlling: bool = False
    asked_at: int = 0
    # It asked for a size while only watching (a phone fitting the page to its screen), so its size holds while it
    # watches. A viewer that only ever asked while holding control (a desktop pane) hands the page back to the
    # configured size with control.
    keep_size: bool = False


IsOccupied = t.Callable[[], t.Awaitable[bool]]


class _SessionViewport:
    def __init__(self, context: BrowserContext, is_occupied: IsOccupied) -> None:
        self.context = context
        self.is_occupied = is_occupied
        self.occupied = False
        self.viewers: dict[str, _Viewer] = {}
        self.held: Size | None = None
        self.lock = asyncio.Lock()
        self.asks = 0
        context.on("page", self._on_page)

    def wanted(self) -> Size | None:
        if self.occupied:
            return None
        controlling = [v for v in self.viewers.values() if v.controlling]
        if controlling:
            return controlling[0].size
        watching = [v for v in self.viewers.values() if v.keep_size and v.size is not None]
        return max(watching, key=lambda v: v.asked_at).size if watching else None

    async def settle(self, *, check_occupancy: bool) -> None:
        async with self.lock:
            if check_occupancy:
                with contextlib.suppress(Exception):
                    self.occupied = await self.is_occupied()
            wanted = self.wanted()
            if wanted == self.held:
                return
            self.held = wanted
            size = wanted or configured_size()
            for page in list(self.context.pages):
                await _resize(page, size)

    def _on_page(self, page: Page) -> None:
        if self.held is not None:
            asyncio.ensure_future(_resize(page, self.held))

    def forget(self) -> None:
        with contextlib.suppress(Exception):
            self.context.remove_listener("page", self._on_page)


async def _resize(page: Page, size: Size) -> None:
    if page.is_closed() or page.viewport_size == {"width": size.width, "height": size.height}:
        return
    with contextlib.suppress(Exception):
        await page.set_viewport_size({"width": size.width, "height": size.height})


class ViewerViewports:
    def __init__(self) -> None:
        self.sessions: dict[str, _SessionViewport] = {}
        # Control a viewer took before it asked for a size, which is what first brings its session in here.
        self.pending_controls: dict[tuple[str, str], bool] = {}

    def _session(self, session_id: str, context: BrowserContext, is_occupied: IsOccupied) -> _SessionViewport:
        session = self.sessions.get(session_id)
        if session is None or session.context is not context:
            if session is not None:
                session.forget()
            session = _SessionViewport(context, is_occupied)
            self.sessions[session_id] = session
        return session

    async def ask(
        self,
        session_id: str,
        context: BrowserContext,
        is_occupied: IsOccupied,
        viewer_id: str,
        size: Size,
    ) -> None:
        """A viewer of the session has this much space."""
        session = self._session(session_id, context, is_occupied)
        session.asks += 1
        viewer = session.viewers.setdefault(viewer_id, _Viewer())
        pending = self.pending_controls.pop((session_id, viewer_id), None)
        if pending is not None:
            viewer.controlling = pending
        viewer.size, viewer.asked_at = size, session.asks
        if not viewer.controlling:
            # It fits the page to the screen it watches on (a phone), so the size outlives any control it takes.
            viewer.keep_size = True
        await session.settle(check_occupancy=True)

    async def control(self, session_id: str, viewer_id: str, controlling: bool) -> None:
        session = self.sessions.get(session_id)
        if session is None:
            # The viewer holds control before it has asked for a size (a desktop viewer sends its pane after taking
            # control), so remember it until it does.
            self.pending_controls[(session_id, viewer_id)] = controlling
            return
        viewer = session.viewers.setdefault(viewer_id, _Viewer())
        viewer.controlling = controlling
        if not controlling and not viewer.keep_size:
            viewer.size = None
        await session.settle(check_occupancy=True)

    async def leave(self, session_id: str, viewer_id: str) -> None:
        self.pending_controls.pop((session_id, viewer_id), None)
        session = self.sessions.get(session_id)
        if session is None or session.viewers.pop(viewer_id, None) is None:
            return
        await session.settle(check_occupancy=False)
        if not session.viewers and session.held is None:
            session.forget()
            self.sessions.pop(session_id, None)

    async def occupancy_changed(self, session_id: str, occupied: bool) -> None:
        """Called by the session manager: a run took the session (before it uses the browser), or let it go."""
        session = self.sessions.get(session_id)
        if session is None:
            return
        session.occupied = occupied
        await session.settle(check_occupancy=False)


viewer_viewports = ViewerViewports()
