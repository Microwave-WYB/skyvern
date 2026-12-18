"""The CDP relay passes a driver's protocol to the session's browser and back, and only for a caller allowed that
session. A self-hosted deployment's browser listens on its container's loopback, so the relay is how a driver on the
host reaches it."""

from __future__ import annotations

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from websockets.sync.server import serve as sync_serve

from skyvern.config import settings
from skyvern.forge import agent_functions, app
from skyvern.forge.sdk.routes.streaming import cdp_relay


def _echo_browser(websocket: object) -> None:
    """Stands in for the browser's CDP endpoint: answers every frame and names what it got."""
    for message in websocket:  # type: ignore[attr-defined]
        if isinstance(message, str):
            websocket.send(f"echo:{message}")  # type: ignore[attr-defined]
        else:
            websocket.send(b"echo:" + message)  # type: ignore[attr-defined]


@pytest.fixture
def bridge_url():
    server = sync_serve(_echo_browser, "127.0.0.1", 0)
    port = server.socket.getsockname()[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"ws://127.0.0.1:{port}/devtools/browser/test"
    server.shutdown()


def _relay_app() -> FastAPI:
    starlette_app = FastAPI()
    starlette_app.websocket("/v1/browser_sessions/{browser_session_id}/cdp")(cdp_relay.browser_session_cdp_relay)
    return starlette_app


def _stub_session(monkeypatch: pytest.MonkeyPatch, address: str | None, *, completed: bool = False) -> None:
    session = SimpleNamespace(browser_address=address, completed_at="2026-01-01" if completed else None)

    async def get_persistent_browser_session(browser_session_id: str, organization_id: str | None) -> object:
        return session if browser_session_id == "pbs_1" else None

    monkeypatch.setattr(
        app,
        "DATABASE",
        SimpleNamespace(
            browser_sessions=SimpleNamespace(get_persistent_browser_session=get_persistent_browser_session)
        ),
    )
    monkeypatch.setattr(cdp_relay, "get_current_org", _org_returning(SimpleNamespace(organization_id="o_1")))


def _org_returning(org: object):
    async def get_current_org(**_kwargs: object) -> object:
        return org

    return get_current_org


def test_a_driver_reaches_the_browser_and_its_answers_come_back(
    monkeypatch: pytest.MonkeyPatch, bridge_url: str
) -> None:
    _stub_session(monkeypatch, bridge_url)
    with (
        TestClient(_relay_app()) as client,
        client.websocket_connect("/v1/browser_sessions/pbs_1/cdp", headers={"x-api-key": "key"}) as driver,
    ):
        driver.send_text('{"id":1,"method":"Browser.getVersion"}')
        assert driver.receive_text() == 'echo:{"id":1,"method":"Browser.getVersion"}'
        driver.send_bytes(b"\x01\x02")
        assert driver.receive_bytes() == b"echo:\x01\x02"


def _refused_code(path: str, headers: dict[str, str]) -> int | None:
    """The close code a driver sees when the relay turns it away."""
    with TestClient(_relay_app()) as client:
        try:
            with client.websocket_connect(path, headers=headers) as driver:
                driver.receive_text()
        except WebSocketDisconnect as closed:
            return closed.code
    return None


def test_a_caller_without_credentials_is_refused(monkeypatch: pytest.MonkeyPatch, bridge_url: str) -> None:
    _stub_session(monkeypatch, bridge_url)

    async def refuse(**_kwargs: object) -> object:
        raise HTTPException(status_code=401, detail="invalid api key")

    monkeypatch.setattr(cdp_relay, "get_current_org", refuse)
    code = _refused_code("/v1/browser_sessions/pbs_1/cdp", {})
    assert code == 1008


@pytest.mark.parametrize(
    ("address", "completed"),
    [(None, False), ("ws://127.0.0.1:1/devtools/browser/x", True)],
    ids=["a session with no browser up", "a finished session"],
)
def test_a_session_with_no_running_browser_is_refused(
    monkeypatch: pytest.MonkeyPatch, address: str | None, completed: bool
) -> None:
    _stub_session(monkeypatch, address, completed=completed)
    code = _refused_code("/v1/browser_sessions/pbs_1/cdp", {"x-api-key": "key"})
    assert code == 1008


@pytest.mark.asyncio
async def test_a_session_reports_the_relay_address_when_one_is_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    functions = agent_functions.AgentFunction()
    arguments = {
        "organization_id": "o_1",
        "browser_session_id": "pbs_1",
        "browser_address": "ws://127.0.0.1:9223/devtools/browser/x",
        "upstream_cdp_url": None,
    }

    monkeypatch.setattr(settings, "BROWSER_CDP_RELAY_BASE_URL", "ws://127.0.0.1:8000/v1/")
    assert await functions.resolve_browser_session_connect_url(**arguments) == (
        "ws://127.0.0.1:8000/v1/browser_sessions/pbs_1/cdp"
    )

    monkeypatch.setattr(settings, "BROWSER_CDP_RELAY_BASE_URL", None)
    assert await functions.resolve_browser_session_connect_url(**arguments) == arguments["browser_address"]

    # A session whose browser is not up yet reports no address at all, relay or not.
    monkeypatch.setattr(settings, "BROWSER_CDP_RELAY_BASE_URL", "ws://127.0.0.1:8000/v1")
    assert await functions.resolve_browser_session_connect_url(**{**arguments, "browser_address": None}) is None
