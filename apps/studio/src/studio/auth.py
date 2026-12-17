"""Who may use the studio: whoever the game master service counts as its operator.

The game master service owns sign-in. The studio passes the request's session cookie on and asks;
when that service runs without a password, it answers yes to everyone, and so does the studio.
There is one place that decides.
"""

import hmac
from typing import Annotated, cast

import httpx
from fastapi import Cookie, Depends, Header, HTTPException, Request, status

SESSION_COOKIE = "gm_session"


class SessionChecker:
    """Asks the game master service whether a request is from its operator."""

    def __init__(self, client: httpx.AsyncClient, core_url: str) -> None:
        self._client = client
        self._me = f"{core_url.rstrip('/')}/api/me"
        self._again = f"{core_url.rstrip('/')}/api/again"

    async def signed_in(self, cookie: str | None) -> bool:
        headers = {"cookie": f"{SESSION_COOKIE}={cookie}"} if cookie else {}
        try:
            response = await self._client.get(self._me, headers=headers, timeout=10)
        except httpx.HTTPError as error:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "the game master service cannot be reached to check the session"
            ) from error
        if response.status_code != httpx.codes.OK:
            return False
        body: object = response.json()
        return isinstance(body, dict) and cast("dict[str, object]", body).get("signedIn") is True

    async def again(self, cookie: str | None, password: str | None) -> None:
        """The web application's password, asked again for a control that could open the service (#277).

        The game master service decides: with no password set it refuses (`open`), and the page shows
        its sentence, which says what to set instead; with one, the password must come with the request.
        Raises 403 with `{"error", "again" | "open"}` as the detail; returns when the request may go on.
        """
        headers = {"cookie": f"{SESSION_COOKIE}={cookie}"} if cookie else {}
        try:
            response = await self._client.post(
                self._again, json={"password": password or ""}, headers=headers, timeout=10
            )
        except httpx.HTTPError as error:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "the game master service cannot be reached to check the password"
            ) from error
        if response.status_code == httpx.codes.OK:
            return
        if response.status_code == httpx.codes.UNAUTHORIZED:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "sign in to the game master's web application first")
        body: object = response.json() if response.content else {}
        said = cast("dict[str, object]", body) if isinstance(body, dict) else {}
        refusal: dict[str, object] = {"error": str(said.get("error") or "the game master service refused it")}
        if said.get("open") is True:
            refusal["open"] = True
        else:
            refusal["again"] = True
        raise HTTPException(status.HTTP_403_FORBIDDEN, refusal)


async def require_operator(request: Request, gm_session: Annotated[str | None, Cookie()] = None) -> None:
    """A FastAPI dependency: 401 unless the game master service says this is its operator."""
    checker: SessionChecker = request.app.state.sessions
    if not await checker.signed_in(gm_session):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "sign in to the game master's web application first")


Operator = Annotated[None, Depends(require_operator)]


async def require_service(request: Request, authorization: Annotated[str | None, Header()] = None) -> None:
    """A FastAPI dependency: 401 unless the caller holds the token this service shares with the game master service."""
    expected: str = request.app.state.service_token
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not given or not hmac.compare_digest(given.encode(), expected.encode()):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "this is for the game master service")


Service = Annotated[None, Depends(require_service)]
