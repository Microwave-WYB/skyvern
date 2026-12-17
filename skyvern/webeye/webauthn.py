"""Turn passkeys (WebAuthn) off in a browser context.

A session's browser has no passkeys and no platform authenticator, and nobody can answer an OS passkey prompt in it.
A site that prefers passkeys (a Google account set to "passkey first") then waits on `navigator.credentials.get`
forever instead of offering its other ways to sign in. With WebAuthn off, every page sees no platform authenticator
and a passkey request fails at once with NotAllowedError, which sites take as "the user declined", so they fall back
to a password or another method. Requests for other credential types pass through.
"""

from __future__ import annotations

from playwright.async_api import BrowserContext

DISABLE_WEBAUTHN_SCRIPT = r"""
(() => {
  const declined = () => new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError');
  try {
    if (window.PublicKeyCredential) {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(false);
      PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
    }
    if (navigator.credentials) {
      const get = navigator.credentials.get.bind(navigator.credentials);
      const create = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.get = (options) => (options && options.publicKey) ? Promise.reject(declined()) : get(options);
      navigator.credentials.create = (options) => (options && options.publicKey) ? Promise.reject(declined()) : create(options);
    }
  } catch (error) {}
})();
"""


async def disable_webauthn(context: BrowserContext) -> None:
    """Every document the context loads from now on (pages, popups, new tabs, frames) runs without passkeys."""
    await context.add_init_script(DISABLE_WEBAUTHN_SCRIPT)
