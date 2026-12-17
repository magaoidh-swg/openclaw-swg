"""Which of the Studio's jobs this stack has, as the game master service says (issue #297).

A service whose driver has no author mode (a Core3 server) offers no authoring agent: Studio chat, writing a
story and writing an arc are not on that stack, and this service does not connect its authoring agent there. The
service answers ``GET /runner/jobs`` with the runner's key; a service from before that route, or one that is not
up yet, says nothing, and then every job is shown and the agent connects as before.
"""

import logging

import httpx

from studio.models import JOBS, JobId

log = logging.getLogger("studio")

# The jobs that are the authoring agent's: it is connected only when the service has them.
AUTHORING: tuple[JobId, ...] = ("chat", "story", "arc")


async def service_jobs(client: httpx.AsyncClient, core_url: str, secret: str) -> frozenset[JobId] | None:
    """The jobs the game master service has, or None when it did not say (not up yet, or from before #297)."""
    try:
        reply = await client.get(
            f"{core_url.rstrip('/')}/runner/jobs", headers={"Authorization": f"Bearer {secret}"}, timeout=5.0
        )
        listed = reply.json().get("jobs") if reply.status_code == httpx.codes.OK else None
    except Exception:  # noqa: BLE001 - whatever the answer was, the service did not say
        return None
    if not isinstance(listed, list):
        return None
    return frozenset(job for job in JOBS if job in listed)


def has_authoring(jobs: frozenset[JobId] | None) -> bool:
    """Whether to connect the authoring agent: yes unless the service said it has none of its jobs."""
    return jobs is None or any(job in jobs for job in AUTHORING)


def not_offered(jobs: frozenset[JobId]) -> str:
    """One sentence: the jobs this stack has, and the ones it does not."""
    have = [JOBS[job].label for job in JOBS if job in jobs]
    absent = [JOBS[job].label for job in JOBS if job not in jobs]
    if not absent:
        return ""
    has = f"these of the Studio's jobs: {', '.join(have)}" if have else "none of the Studio's jobs"
    return (
        f"This server's game master service has {has}."
        f" Not on this server: {', '.join(absent)}. Its kind of game server has no mode for them"
        " (the authoring jobs need an author mode, the review a reviewer mode, and a character's voice and the news"
        " a game that has them), so no model is chosen for them here."
    )


NO_AUTHOR = (
    "the authoring agent is not connected: this game master service has no author mode, so Studio chat, writing a"
    " story and writing an arc are not offered on this server"
)
