"""Requests another web site makes in a person's browser (#415), refused before any route runs.

The rule is the game master service's (``packages/core/same-origin.ts``), for the Studio's routes the
pages reach under ``/studio``: a request that changes something (anything but GET and HEAD) goes on
only as JSON (``content-type: application/json``, which a browser sends to another origin only after a
preflight this service never answers yes to) and from the same origin (``Sec-Fetch-Site`` is
``same-origin`` or ``none``; without it, an ``Origin`` header names this host). The game master
service's own calls carry no ``Origin`` and send JSON. The routes that take the service's key on every
request (``Service`` in auth.py) are the explicit exceptions: a browser cannot send an
``Authorization`` header to another origin without a preflight either.
"""

import json
from urllib.parse import urlsplit

from starlette.types import ASGIApp, Receive, Scope, Send

CROSS_SITE_REFUSAL = (
    "This is done only from this web application's own page: a request that changes something must come from the"
    " page itself and be sent as JSON (content-type application/json). A request another web site makes in your"
    " browser cannot be."
)

# The routes that check the game master service's key on every request (Service in auth.py): tested to be exactly so.
KEYED_PATHS = ("/studio/voice", "/studio/news", "/studio/scenarios/turns")

READS = frozenset({"GET", "HEAD"})


def cross_site(method: str, headers: dict[str, str]) -> str | None:
    """None when the request may go on; otherwise why it is refused. ``headers`` have lower-case names."""
    if method.upper() in READS:
        return None
    site = headers.get("sec-fetch-site")
    if site is not None and site.strip().lower() not in {"same-origin", "none"}:
        return CROSS_SITE_REFUSAL
    origin = headers.get("origin")
    if site is None and origin is not None and not _same_host(origin, headers.get("host")):
        return CROSS_SITE_REFUSAL
    kind = headers.get("content-type", "").split(";")[0].strip().lower()
    if kind != "application/json":
        return CROSS_SITE_REFUSAL
    return None


def _same_host(origin: str, host: str | None) -> bool:
    if not host:
        return False
    try:
        parts = urlsplit(origin)
    except ValueError:
        return False
    return parts.scheme in {"http", "https"} and parts.netloc.lower() == host.strip().lower()


class SameOriginOnly:
    """ASGI middleware: the rule above, before any route of the application."""

    def __init__(self, app: ASGIApp, keyed: tuple[str, ...] = KEYED_PATHS) -> None:
        self.app = app
        self.keyed = keyed

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in self.keyed:
            await self.app(scope, receive, send)
            return
        headers: dict[str, str] = {}
        for name, value in scope["headers"]:
            headers.setdefault(name.decode("latin-1").lower(), value.decode("latin-1"))
        refused = cross_site(scope["method"], headers)
        if refused is None:
            await self.app(scope, receive, send)
            return
        body = json.dumps({"detail": {"error": refused, "crossSite": True}}).encode()
        await send(
            {
                "type": "http.response.start",
                "status": 403,
                "headers": [(b"content-type", b"application/json"), (b"cache-control", b"no-store")],
            }
        )
        await send({"type": "http.response.body", "body": body})
