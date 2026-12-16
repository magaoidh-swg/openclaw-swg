"""The prompts of the Studio's jobs that a person edits on the Prompts page (issue #144).

The versions live in the game master's store, with one live version for each job; none is the
built-in text in ``agent.py``. A run asks the game master service, with the Studio's key, which
version is live, and records what it used with its model call. What a job may do is not in its
prompt: the header the Studio writes above it says it, and the author role's tools hold it.
"""

import hashlib
from typing import Any, cast

import httpx
from pydantic import BaseModel

from studio.models import JobId

# The jobs whose prompt can be edited, and the slot each has in the game master's store.
EDITABLE: dict[JobId, str] = {"chat": "job:chat", "story": "job:story", "arc": "job:arc"}


def prompt_hash(text: str) -> str:
    """A text's hash, as the game master service makes it: sha256 of the UTF-8 text, the first 16 hex digits."""
    return hashlib.sha256(text.encode()).hexdigest()[:16]


class LivePrompt(BaseModel):
    """The text a run uses: a version's, or the built-in one (version None).

    ``problem`` says why the live one was not read, when it was not.
    """

    version: int | None = None
    text: str | None = None
    problem: str | None = None

    def words(self) -> str:
        """What a run's row says it ran with: "v3", "built-in", or "built-in (…)"."""
        if self.version is not None:
            return f"v{self.version}"
        return f"built-in ({self.problem})" if self.problem else "built-in"


async def live_prompt(client: httpx.AsyncClient, core_url: str, key: str, slot: str) -> LivePrompt:
    """Ask the game master service which version of a slot is live. Never raises: the built-in one is the fallback."""
    kind, _, name = slot.partition(":")
    try:
        reply = await client.get(
            f"{core_url.rstrip('/')}/runner/prompt/{kind}/{name}",
            headers={"authorization": f"Bearer {key}"},
            timeout=10,
        )
        reply.raise_for_status()
        body = cast("dict[str, Any]", reply.json())
    except (httpx.HTTPError, ValueError) as error:
        return LivePrompt(problem=f"the live one could not be read: {type(error).__name__}")
    version = body.get("version")
    text = body.get("text")
    if isinstance(version, int) and isinstance(text, str) and text.strip():
        return LivePrompt(version=version, text=text)
    return LivePrompt()
