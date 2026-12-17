"""Passkeys off in a real Chromium: the page, and a popup it opens, see no platform authenticator and a passkey
request fails at once; without the switch the page keeps Chromium's own WebAuthn."""

import asyncio

import pytest
from playwright.async_api import Page, async_playwright

from skyvern.webeye.webauthn import disable_webauthn
from tests.unit.chromium_probe import chromium_available

PAGE = "<html><body><a id='open' href='/' target='_blank'>popup</a></body></html>"

PROBE = """async () => {
  const platform = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  const conditional = await PublicKeyCredential.isConditionalMediationAvailable();
  const started = performance.now();
  const outcome = await Promise.race([
    navigator.credentials.get({publicKey: {challenge: new Uint8Array(32), timeout: 60000}})
      .then(() => 'resolved', (error) => error.name),
    new Promise((resolve) => setTimeout(() => resolve('pending'), 2000)),
  ]);
  return {platform, conditional, outcome, ms: performance.now() - started};
}"""


async def _serve(page: Page) -> None:
    await page.context.route("https://webauthn.test/**", lambda route: route.fulfill(body=PAGE, content_type="text/html"))


@pytest.fixture
async def context():
    if not await asyncio.to_thread(chromium_available):
        pytest.skip("Chromium is not installed")
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        try:
            yield await browser.new_context()
        finally:
            await browser.close()


@pytest.mark.asyncio
async def test_pages_and_popups_have_no_passkeys(context) -> None:
    await disable_webauthn(context)
    page = await context.new_page()
    await _serve(page)
    await page.goto("https://webauthn.test/")
    async with context.expect_page() as opened:
        await page.click("#open")
    popup = await opened.value
    await popup.wait_for_load_state()

    for target in (page, popup):
        probe = await target.evaluate(PROBE)
        assert probe["platform"] is False
        assert probe["conditional"] is False
        assert probe["outcome"] == "NotAllowedError"
        assert probe["ms"] < 500


@pytest.mark.asyncio
async def test_without_the_switch_webauthn_is_untouched(context) -> None:
    page = await context.new_page()
    await _serve(page)
    await page.goto("https://webauthn.test/")
    untouched = await page.evaluate(
        "() => [navigator.credentials.get, PublicKeyCredential.isConditionalMediationAvailable].every("
        "(f) => /\\[native code\\]/.test(Function.prototype.toString.call(f)))"
    )
    assert untouched is True
