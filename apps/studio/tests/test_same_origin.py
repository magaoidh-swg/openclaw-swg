"""Another web site's request in the owner's browser (#415): refused before any route of the Studio runs.

The routes are read from the application's own route table (its OpenAPI description), so a route added
later is in this test.
No database and no game master service: a refused request never reaches them.
"""

import re

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr

from studio.app import create_app
from studio.config import Settings
from studio.same_origin import CROSS_SITE_REFUSAL, KEYED_PATHS, SameOriginOnly, cross_site

FOREIGN = "https://elsewhere.example"
# What a page on another web site can make the browser send, and a program that does not send JSON.
ACROSS: list[tuple[str, dict[str, str], bytes]] = [
    (
        "text/plain",
        {"content-type": "text/plain;charset=UTF-8", "origin": FOREIGN, "sec-fetch-site": "cross-site"},
        b"{}",
    ),
    (
        "a form",
        {"content-type": "application/x-www-form-urlencoded", "origin": FOREIGN, "sec-fetch-site": "cross-site"},
        b"a=1",
    ),
    ("no content type", {"origin": FOREIGN, "sec-fetch-site": "cross-site"}, b"{}"),
    ("text/plain, Origin only", {"content-type": "text/plain", "origin": FOREIGN}, b"{}"),
    ("text/plain, no Origin", {"content-type": "text/plain"}, b"{}"),
    ("JSON marked cross-site", {"content-type": "application/json", "sec-fetch-site": "cross-site"}, b"{}"),
    ("JSON from a sibling site", {"content-type": "application/json", "sec-fetch-site": "same-site"}, b"{}"),
    ("JSON, foreign Origin", {"content-type": "application/json", "origin": FOREIGN}, b"{}"),
    ("JSON, Origin null", {"content-type": "application/json", "origin": "null"}, b"{}"),
]


def studio() -> FastAPI:
    settings = Settings(
        database_url="postgresql://unused", mcp_token=SecretStr("t" * 32), core_url="http://core", runner=False
    )
    return create_app(settings, core=httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(500))))


def writes(app: FastAPI) -> list[tuple[str, str, bool]]:
    """Every (method, path) of the route table that is not a read, with each path parameter filled in, and
    whether it takes the service's key (an ``authorization`` header: ``Service`` in auth.py). Read from the
    application's OpenAPI description, which FastAPI makes from its routes."""
    out: list[tuple[str, str, bool]] = []
    paths: dict[str, dict[str, dict[str, object]]] = app.openapi()["paths"]
    for path, operations in paths.items():
        for method, operation in operations.items():
            if method.upper() in {"GET", "HEAD"}:
                continue
            params = operation.get("parameters", [])
            key = isinstance(params, list) and any(
                isinstance(p, dict) and p.get("in") == "header" and str(p.get("name")).lower() == "authorization"
                for p in params
            )
            out.append((method.upper(), re.sub(r"\{[^}]+\}", "x1", path), key))
    return sorted(out)


async def test_every_route_that_changes_something_refuses_another_sites_request() -> None:
    app = studio()
    routes = writes(app)
    # a floor, not the count: a route that is added comes in by itself
    assert len(routes) >= 12
    assert ("POST", "/studio/chat", False) in routes
    assert ("PUT", "/studio/settings/providers/x1", False) in routes
    wrong: list[str] = []
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio") as client:
        for method, path, _ in routes:
            if path in KEYED_PATHS:
                continue
            for what, headers, body in ACROSS:
                r = await client.request(method, path, headers=headers, content=body)
                if r.status_code != 403 or r.json() != {"detail": {"error": CROSS_SITE_REFUSAL, "crossSite": True}}:
                    wrong.append(f"{method} {path} ({what}): {r.status_code} {r.text[:120]}")
    assert wrong == []


def test_the_exceptions_are_exactly_the_routes_that_take_the_service_key() -> None:
    assert sorted(KEYED_PATHS) == sorted({path for _, path, key in writes(studio()) if key})


@pytest.mark.parametrize(
    ("method", "headers", "goes_on"),
    [
        ("GET", {"sec-fetch-site": "cross-site"}, True),
        ("POST", {"content-type": "application/json", "sec-fetch-site": "same-origin"}, True),
        ("POST", {"content-type": "Application/JSON; charset=utf-8"}, True),
        (
            "POST",
            {"content-type": "application/json", "origin": "http://gm.example:8080", "host": "gm.example:8080"},
            True,
        ),
        ("DELETE", {"content-type": "application/json", "sec-fetch-site": "same-origin"}, True),
        ("DELETE", {"sec-fetch-site": "same-origin"}, False),
        (
            "POST",
            {"content-type": "application/json", "origin": "http://gm.example:8081", "host": "gm.example:8080"},
            False,
        ),
        ("POST", {"content-type": "application/jsonx"}, False),
        ("OPTIONS", {"origin": FOREIGN}, False),
    ],
)
def test_the_rule(method: str, headers: dict[str, str], goes_on: bool) -> None:
    assert (cross_site(method, headers) is None) is goes_on


async def test_the_pages_own_request_goes_on() -> None:
    reached: list[str] = []
    inner = FastAPI()

    @inner.post("/studio/conversations")
    async def made() -> dict[str, bool]:
        reached.append("made")
        return {"ok": True}

    inner.add_middleware(SameOriginOnly)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=inner), base_url="http://studio") as client:
        own = await client.post(
            "/studio/conversations", json={}, headers={"sec-fetch-site": "same-origin", "origin": "http://studio"}
        )
        assert own.status_code == 200
        assert (
            await client.post("/studio/conversations", content=b"{}", headers={"content-type": "text/plain"})
        ).status_code == 403
    assert reached == ["made"]
