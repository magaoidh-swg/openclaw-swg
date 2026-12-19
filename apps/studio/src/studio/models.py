"""Which model does which job, and the providers the models come from.

A person sets these on the Settings page. A provider is reached with an API key (or, for a local
one, only an address); a job names a provider, one of its models and an effort. The environment
variables of :mod:`studio.config` are what a server uses before anything is set here.

Keys are encrypted before they are stored, with a key derived from a secret this service already
holds, and they never leave the service: the API says only whether one is set and how it ends.
"""

import base64
import hashlib
from typing import Any, Literal

import httpx
from anthropic import AsyncAnthropic
from cryptography.fernet import Fernet, InvalidToken
from openai import AsyncOpenAI
from pydantic import BaseModel, Field, SecretStr
from strands.models import CacheConfig, Model
from strands.models.anthropic import AnthropicModel
from strands.models.ollama import OllamaModel
from strands.models.openai import OpenAIModel

from studio.config import Settings

type ProviderId = Literal["anthropic", "openai", "xai", "compatible", "ollama"]
type JobId = Literal["chat", "story", "arc", "suggest", "voice", "answer", "news", "review"]
type Effort = Literal["default", "low", "medium", "high", "xhigh", "max"]
# Whether the model thinks before it answers: on, off, or what the model does when it is not told.
type Thinking = Literal["default", "on", "off"]


class ProviderKind(BaseModel):
    """What one kind of provider needs and offers."""

    label: str
    help: str
    needs_key: bool
    needs_url: bool
    default_url: str | None = None
    efforts: tuple[Effort, ...]
    # Whether the provider has a switch for thinking of its own, apart from the effort.
    thinking: bool = False


PROVIDERS: dict[ProviderId, ProviderKind] = {
    "anthropic": ProviderKind(
        label="Anthropic (Claude)",
        help="An API key from the Anthropic Console. A Claude subscription cannot be used here.",
        needs_key=True,
        needs_url=False,
        efforts=("default", "low", "medium", "high", "xhigh", "max"),
        thinking=True,
    ),
    "openai": ProviderKind(
        label="OpenAI",
        help="An API key from the OpenAI platform.",
        needs_key=True,
        needs_url=False,
        efforts=("default", "low", "medium", "high"),
    ),
    "xai": ProviderKind(
        label="xAI (Grok)",
        help="An API key from the xAI console.",
        needs_key=True,
        needs_url=False,
        default_url="https://api.x.ai/v1",
        efforts=("default", "low", "high"),
    ),
    "compatible": ProviderKind(
        label="Another OpenAI-compatible server",
        help="Its address (ending in /v1 for most) and, when it wants one, a key.",
        needs_key=False,
        needs_url=True,
        efforts=("default", "low", "medium", "high"),
    ),
    "ollama": ProviderKind(
        label="Ollama (a model on your own machine)",
        help="The address of the Ollama server, such as http://my-machine:11434. No key. The models one machine can"
        " run were not good enough for this server's jobs that use tools: a hosted model with a key is the"
        " recommended set-up, and a model known to be too small is marked on its job.",
        needs_key=False,
        needs_url=True,
        efforts=("default",),
    ),
}


class JobKind(BaseModel):
    """One job a model is chosen for."""

    label: str
    help: str
    max_tokens: int


JOBS: dict[JobId, JobKind] = {
    "chat": JobKind(
        label="Writers' room chat",
        help="Talking with you in the Writers' room: questions, themes, events, characters, places.",
        max_tokens=16000,
    ),
    "story": JobKind(
        label="Writing a story",
        help="Turning a story you tell into a complete, playable one. The most demanding job: every place and"
        " creature looked up, every line kept. Use the strongest model you have.",
        max_tokens=32000,
    ),
    "arc": JobKind(
        label="Writing an arc",
        help="A story for the whole server in phases over days or weeks.",
        max_tokens=16000,
    ),
    "suggest": JobKind(
        label="Suggesting a value for one field",
        help="One value for one field of a form, each time you press Suggest beside it: it is shown beside the"
        " field and is not in the form until you press Use. Asked often, and you wait for it: use a fast, cheap"
        " model that calls tools well.",
        max_tokens=4000,
    ),
    "voice": JobKind(
        label="A character answering a player",
        help="One spoken line, each time a player speaks to a character that answers by itself: one placed in the"
        " world, or one in a scene of a story the server runs. Asked often and read at once: use a fast, cheap"
        " model and a low effort.",
        max_tokens=2000,
    ),
    "answer": JobKind(
        label="Answering a player in game",
        help="Every agent's name players write to in game: the model reads the"
        " player's tell, calls the agent's tools and writes the answer while the player waits. An agent given a model"
        " of its own on the Agents page uses that one instead. Use a model that calls tools well; every turn's tokens"
        " count against the name's limits.",
        max_tokens=8000,
    ),
    "news": JobKind(
        label="Writing the news",
        help="A headline made by rule, written again as a NewsNet bulletin would put it, when the News page's"
        " switch is on. Each one waits on the News page until you publish it. A short request for each piece of"
        " news, a few a day: a fast, cheap model is enough.",
        max_tokens=2000,
    ),
    "review": JobKind(
        label="Reviewing feedback",
        help="Reading the feedback people left on finished work and drafting lessons, prompt versions and issue"
        " texts, each for you to approve. Run when you click Review feedback on the Feedback page, or weekly when you"
        " switch that on. It reads a lot and writes little: a model that calls tools well.",
        max_tokens=16000,
    ),
}


class Recommended(BaseModel):
    """The model this product recommends for a job when a provider's key is set."""

    provider: ProviderId
    model: str
    effort: Effort


# The recommended set-up is a hosted model with a key, Claude first (the owner's decision of 2026-12-16, issue #218):
# a fast, cheap model at low effort where a player waits for the answer, a stronger one at low effort for the
# Studio's writing. xAI is offered the same way when only its key is set; how its models take an effort and tools is
# *unverified* in this product, so its effort is left to the provider. A local model is never recommended.
RECOMMENDED: dict[ProviderId, dict[JobId, tuple[str, Effort]]] = {
    "anthropic": {
        "answer": ("claude-haiku-5-5", "low"),
        "voice": ("claude-haiku-5-5", "low"),
        "news": ("claude-haiku-5-5", "low"),
        "suggest": ("claude-haiku-5-5", "low"),
        "chat": ("claude-sonnet-5-5", "low"),
        "story": ("claude-sonnet-5-5", "low"),
        "arc": ("claude-sonnet-5-5", "low"),
        "review": ("claude-sonnet-5-5", "low"),
    },
    "xai": {
        "answer": ("grok-4.3", "default"),
        "voice": ("grok-4.3", "default"),
        "news": ("grok-4.3", "default"),
        "suggest": ("grok-4.3", "default"),
        "chat": ("grok-4.7", "default"),
        "story": ("grok-4.7", "default"),
        "arc": ("grok-4.7", "default"),
        "review": ("grok-4.7", "default"),
    },
}


def recommended(job: JobId, keyed: set[ProviderId]) -> Recommended | None:
    """The recommended model of a job from the first provider, in the order above, whose key is set."""
    for provider, jobs in RECOMMENDED.items():
        if provider in keyed and job in jobs:
            model, effort = jobs[job]
            return Recommended(provider=provider, model=model, effort=effort)
    return None


# An agent answered in game may have a model of its own (#328), kept as a row of `studio.job` under this key and its
# role id (`agent:gamemaster`). Without one, its turns use the job "Answering a player in game".
AGENT_KEY = "agent:"
# The agents answered in game, by role id, for which a model of their own is offered. A role of another driver may be
# saved too (`AGENT_ROLE`); these are the ones a recommendation is known for.
AGENT_ROLES: tuple[str, ...] = ("support", "gamemaster", "staff")
AGENT_ROLE = r"^[a-z]{2,20}$"

# What this product recommends for each agent, with the reasons of docs/proposals/agents-review.md section 6.4: a
# fast, cheap model at low effort where a player waits and a person or the service checks the result (Support's plan
# is approved by a person; the typed calls of Core3's Game master (`staff`) are held to caps), a stronger one where a
# mistake costs the world and nobody reads it before it runs (the Game Master writes quests and improvises characters'
# lines alone).
RECOMMENDED_AGENTS: dict[ProviderId, dict[str, tuple[str, Effort]]] = {
    "anthropic": {
        "support": ("claude-haiku-5-5", "low"),
        "staff": ("claude-haiku-5-5", "low"),
        "gamemaster": ("claude-sonnet-5-5", "low"),
    },
    "xai": {
        "support": ("grok-4.3", "default"),
        "staff": ("grok-4.3", "default"),
        "gamemaster": ("grok-4.7", "default"),
    },
}


def recommended_agent(role: str, keyed: set[ProviderId]) -> Recommended | None:
    """The recommended model of an agent from the first provider, in the order above, whose key is set."""
    for provider, roles in RECOMMENDED_AGENTS.items():
        if provider in keyed and role in roles:
            model, effort = roles[role]
            return Recommended(provider=provider, model=model, effort=effort)
    return None


class TooSmall(BaseModel):
    """Models this product has seen fail at some jobs. Matched by id, on any provider that serves them."""

    models: tuple[str, ...]
    jobs: tuple[JobId, ...]
    why: str


# The jobs whose model calls tools. A character's line and a headline are words only.
WITH_TOOLS: tuple[JobId, ...] = ("chat", "story", "arc", "suggest", "answer", "review")

# What was seen (docs/knowledge/small-local-models.md). Add a model here when it fails a job on a real server.
TOO_SMALL: tuple[TooSmall, ...] = (
    TooSmall(
        models=("qwen3", "qwen3:latest", "qwen3:0.6b", "qwen3:1.7b", "qwen3:4b", "qwen3:8b", "qwen3:14b"),
        jobs=WITH_TOOLS,
        why="qwen3 14b answering players closed a ticket it had marked not verified, ran past its token cap and took a"
        " made-up character from an example for a real one; it could not hold a whole story. A smaller one does less.",
    ),
    TooSmall(
        models=("gpt-oss:20b",),
        jobs=("arc",),
        why="gpt-oss 20b failed the arc job twice with tool calls that were not valid JSON.",
    ),
)


def too_small(model: str, job: JobId) -> str | None:
    """Why a model is known to be too small for a job, or None. A tag after the size (qwen3:14b-q8_0) is the same."""
    name = model.strip().lower()
    for entry in TOO_SMALL:
        if job in entry.jobs and any(name == m or name.startswith(f"{m}-") for m in entry.models):
            return f"Known to be too small for this job: {entry.why}"
    return None


# How Claude models take "thinking off" (Anthropic's model documentation, read 2026-12-16). Every current Claude
# model refuses budget_tokens: thinking is adaptive, and the effort guides it. Matched as model families (a snapshot
# date at the end of an id is the same family).
THINKING_NEVER_OFF: tuple[str, ...] = (
    "claude-fable-5",
    "claude-fable-5-1",
    "claude-fable-5-2",
    "claude-mythos-5",
    "claude-mythos-5-1",
    "claude-mythos-5-2",
    "claude-opus-5-5",
)
# Off is {"type": "between_tools"} on these, and only at effort high or below.
THINKING_BETWEEN_TOOLS: tuple[str, ...] = ("claude-sonnet-5-5",)
# Off is {"type": "disabled"}, accepted only at effort high or below.
THINKING_OFF_HIGH_OR_BELOW: tuple[str, ...] = ("claude-haiku-5-5", "claude-opus-5")
# These think when the request says nothing about thinking (the same documentation); the others think only
# when told to. Asking one of these for adaptive thinking is what it does anyway.
THINKS_BY_DEFAULT: tuple[str, ...] = (
    *THINKING_NEVER_OFF,
    "claude-opus-5",
    "claude-sonnet-5-5",
    "claude-sonnet-5",
    "claude-haiku-5-5",
)
# Every current Claude model returns its thinking with empty text unless the request asks for a summary
# (`display` is "omitted" by default). The display changes what comes back, never how much the model thinks
# or what it costs. The raw chain of thought is returned by no model.
THINKING_SHOWN: dict[str, str] = {"type": "adaptive", "display": "summarized"}
DATE_SUFFIX = 8


def _family(model: str, families: tuple[str, ...]) -> bool:
    name = model.strip().lower()
    return any(
        name == f
        or (name.startswith(f"{f}-") and name[len(f) + 1 :].isdigit() and len(name) - len(f) - 1 == DATE_SUFFIX)
        for f in families
    )


def thinks_by_default(model: str) -> bool:
    """Whether a Claude model thinks when the request says nothing about thinking."""
    return _family(model, THINKS_BY_DEFAULT)


def thinking_off(model: str, effort: Effort) -> dict[str, str]:
    """What a Claude model takes as "thinking off". Raises ``ValueError`` with a sentence when it takes none."""
    if _family(model, THINKING_NEVER_OFF):
        raise ValueError(f"{model} always thinks: lower its effort instead of turning thinking off")
    high_or_below = effort in {"default", "low", "medium", "high"}
    if _family(model, THINKING_BETWEEN_TOOLS):
        if not high_or_below:
            raise ValueError(f"{model} turns thinking off only at effort high or below")
        return {"type": "between_tools"}
    if _family(model, THINKING_OFF_HIGH_OR_BELOW) and not high_or_below:
        raise ValueError(f"{model} turns thinking off only at effort high or below")
    return {"type": "disabled"}


# What uses a model without a job of its own on this page. Shown so that nobody looks for it.
ELSEWHERE: tuple[tuple[str, str], ...] = (
    (
        "A character of a scene the Game Master stages live, or a placed one that only listens",
        "A turn of the Game Master's name is woken and answers through it, with the Game Master's model on the Agents"
        ' page, or "Answering a player in game" when it has none.',
    ),
    (
        "Each agent that answers in game",
        'Its own model and effort, on its tab on the Agents page; without one, "Answering a player in game".',
    ),
)


class ProviderSaved(BaseModel):
    """A provider as stored: its key already encrypted."""

    id: ProviderId
    base_url: str | None = None
    key: str | None = None


class JobSaved(BaseModel):
    job: JobId
    provider: ProviderId
    model: str
    effort: Effort = "default"


class ModelChoice(BaseModel):
    """Everything needed to call the model of one job."""

    job: JobId
    provider: ProviderId
    model: str
    effort: Effort = "default"
    base_url: str | None = None
    api_key: SecretStr | None = None
    max_tokens: int = 16000
    thinking: Thinking = "default"
    # Where the choice came from: "settings" (the page), "environment" (the server's variables), "chat" (the
    # person chose it in the Writers' room chat, for one conversation), or "agent" (the agent's own model, the Agents
    # page).
    source: Literal["settings", "environment", "chat", "agent"] = "settings"


# What a person can be making in the chat: the jobs its choice may name (the page's MAKING, lib/chat-choice.ts).
CHAT_JOBS: tuple[JobId, ...] = ("chat", "story", "arc")
THINKING: tuple[Thinking, ...] = ("default", "on", "off")


class ChatChoice(BaseModel):
    """The model a person chose in the Writers' room chat for one conversation. Stored with the conversation.

    Its values are plain text here: `picked` checks each one and refuses what is wrong with one sentence, where a
    check of its type would answer with a list a person cannot read.
    """

    job: str = Field(default="chat", max_length=40)
    provider: str = Field(default="", max_length=40)
    model: str = Field(default="", max_length=200)
    effort: str = Field(default="default", max_length=40)
    thinking: str = Field(default="default", max_length=40)


class Vault:
    """Encrypts API keys at rest. The key is derived from a secret the service holds anyway."""

    def __init__(self, secret: SecretStr) -> None:
        digest = hashlib.sha256(b"swg-gamemaster studio settings\x00" + secret.get_secret_value().encode()).digest()
        self._fernet = Fernet(base64.urlsafe_b64encode(digest))

    def seal(self, key: str) -> str:
        return self._fernet.encrypt(key.encode()).decode()

    def open(self, sealed: str | None) -> SecretStr | None:
        """The key, or None when there is none or it was sealed with another secret."""
        if not sealed:
            return None
        try:
            return SecretStr(self._fernet.decrypt(sealed.encode()).decode())
        except InvalidToken, ValueError:
            return None


def hint(key: SecretStr | None) -> str | None:
    """How a stored key ends, so a person can tell which one it is. Never more than four characters."""
    if key is None:
        return None
    value = key.get_secret_value()
    return f"…{value[-4:]}" if len(value) >= 12 else "set"


def from_environment(settings: Settings, job: JobId) -> ModelChoice:
    """What the server's variables say: one model for every job, or, with no model named, the job's recommended one.

    A local provider has no recommended model: without a model named it cannot run, and says so.
    """
    provider: ProviderId = settings.model_provider
    model = settings.model_id.strip()
    effort: Effort = "default"
    if not model and job in RECOMMENDED.get(provider, {}):
        model, effort = RECOMMENDED[provider][job]
    return ModelChoice(
        job=job,
        provider=provider,
        model=model,
        effort=effort,
        base_url=settings.model_base_url,
        api_key=settings.model_api_key,
        max_tokens=max(settings.model_max_tokens, JOBS[job].max_tokens),
        source="environment",
    )


def choose(
    settings: Settings,
    vault: Vault,
    job: JobId,
    jobs: dict[JobId, JobSaved],
    providers: dict[ProviderId, ProviderSaved],
) -> ModelChoice:
    """The model for a job: what the page set for it, else what it set for chat, else the server's variables.

    The server's variables name the provider and the model; its key and address are what the page set for that
    provider, else the variables': a key entered on the Settings page is used even before any job is chosen there.
    """
    saved = jobs.get(job) or jobs.get("chat")
    if saved is None:
        fallback = from_environment(settings, job)
        base_url, api_key = reach(settings, vault, fallback.provider, providers)
        return fallback.model_copy(update={"base_url": base_url, "api_key": api_key})
    kind = PROVIDERS[saved.provider]
    base_url, api_key = reach(settings, vault, saved.provider, providers)
    return ModelChoice(
        job=job,
        provider=saved.provider,
        model=saved.model,
        effort=saved.effort if saved.effort in kind.efforts else "default",
        base_url=base_url,
        api_key=api_key,
        max_tokens=JOBS[job].max_tokens,
    )


class AgentSaved(BaseModel):
    """The model chosen for one agent on the Agents page: a row of `studio.job` under `agent:<role>`."""

    role: str
    provider: ProviderId
    model: str
    effort: Effort = "default"


def choose_for_agent(  # noqa: PLR0913, PLR0917 - what `choose` takes, and the agents' rows
    settings: Settings,
    vault: Vault,
    role: str,
    agents: dict[str, AgentSaved],
    jobs: dict[JobId, JobSaved],
    providers: dict[ProviderId, ProviderSaved],
) -> ModelChoice:
    """The model a turn of an agent runs on: the agent's own, else the job "Answering a player in game" (#328).

    It is still a run of that job: its row on the Model use page, its tokens, its limits. Only the model differs.
    """
    own = agents.get(role)
    if own is None:
        return choose(settings, vault, "answer", jobs, providers)
    kind = PROVIDERS[own.provider]
    base_url, api_key = reach(settings, vault, own.provider, providers)
    return ModelChoice(
        job="answer",
        provider=own.provider,
        model=own.model,
        effort=own.effort if own.effort in kind.efforts else "default",
        base_url=base_url,
        api_key=api_key,
        max_tokens=JOBS["answer"].max_tokens,
        source="agent",
    )


def picked(
    settings: Settings, vault: Vault, chosen: ChatChoice, providers: dict[ProviderId, ProviderSaved]
) -> ModelChoice:
    """The model a person chose in the chat. Raises ``ValueError`` with a sentence when it cannot be used.

    The provider must be one this service knows and set up here (a key is never typed in the chat), the model must
    be named, and the effort and the thinking must be ones the provider takes. Nothing the person sent is said back.
    """
    job = next((j for j in CHAT_JOBS if j == chosen.job), None)
    if job is None:
        raise ValueError("what you are making must be anything (chat), a story or an arc")
    provider = next((p for p in PROVIDERS if p == chosen.provider), None)
    if provider is None:
        raise ValueError("there is no such provider: the Settings page lists the ones this service knows")
    kind = PROVIDERS[provider]
    model = chosen.model.strip()
    if not model:
        raise ValueError(f"no model is chosen: choose one of {kind.label}'s models")
    effort = next((e for e in kind.efforts if e == chosen.effort), None)
    if effort is None:
        raise ValueError(f"{kind.label} takes effort {', '.join(kind.efforts)}")
    thinking = next((t for t in THINKING if t == chosen.thinking), None)
    if thinking is None:
        raise ValueError("thinking is on, off or the model's default")
    if thinking != "default" and not kind.thinking:
        raise ValueError(f"{kind.label} has no switch for thinking: its effort decides how much it thinks")
    if provider == "anthropic" and thinking == "off":
        thinking_off(model, effort)
    base_url, api_key = reach(settings, vault, provider, providers)
    if kind.needs_key and api_key is None:
        raise ValueError(f"{kind.label} has no API key: add one on the Settings page")
    if kind.needs_url and not base_url:
        raise ValueError(f"{kind.label} has no address: add one on the Settings page")
    return ModelChoice(
        job=job,
        provider=provider,
        model=model,
        effort=effort,
        thinking=thinking,
        base_url=base_url,
        api_key=api_key,
        max_tokens=JOBS[job].max_tokens,
        source="chat",
    )


def has_value(secret: SecretStr | None) -> bool:
    """An empty variable is no key."""
    return secret is not None and bool(secret.get_secret_value().strip())


def reach(
    settings: Settings, vault: Vault, provider: ProviderId, providers: dict[ProviderId, ProviderSaved]
) -> tuple[str | None, SecretStr | None]:
    """A provider's address and key: what the page set, else what the server's variables give that same provider."""
    stored = providers.get(provider)
    own = provider == settings.model_provider
    base_url = stored.base_url if stored and stored.base_url else None
    key = vault.open(stored.key if stored else None)
    return (
        base_url or (settings.model_base_url if own else None) or PROVIDERS[provider].default_url,
        key or (settings.model_api_key if own and has_value(settings.model_api_key) else None),
    )


def hosted_at_standard_endpoint(provider: ProviderId, base_url: str | None) -> bool:
    """Whether a provider is reached at its own, standard endpoint with a key (#481): a hosted provider whose address
    is its default. A local one (Ollama, another OpenAI-compatible server) is not, and neither is a hosted one sent to
    another address, which may be a model on the person's own machine."""
    kind = PROVIDERS[provider]
    return kind.needs_key and not kind.needs_url and base_url == kind.default_url


def build_model(choice: ModelChoice) -> Model:
    """The model a choice names. Raises ``ValueError`` saying what is missing."""
    key = choice.api_key.get_secret_value() if choice.api_key else None
    kind = PROVIDERS[choice.provider]
    if kind.needs_key and not key:
        raise ValueError(f"{kind.label} has no API key: add one on the Settings page")
    if kind.needs_url and not choice.base_url:
        raise ValueError(f"{kind.label} has no address: add one on the Settings page")
    if not choice.model:
        raise ValueError(f"no model is chosen for {JOBS[choice.job].label.lower()}: choose one on the Settings page")
    match choice.provider:
        case "anthropic":
            params: dict[str, Any] = {}
            if choice.effort != "default":
                params["output_config"] = {"effort": choice.effort}
            # A thinking budget (budget_tokens) is never sent: these models refuse it. Thinking is adaptive and
            # the effort guides it. Whenever the model thinks, its summary is asked for, so the chat has
            # something to show (#470): left at "default" that is said only to a model that thinks by itself,
            # and a model that thinks only when told is sent nothing, as before.
            if choice.thinking == "on" or (choice.thinking == "default" and thinks_by_default(choice.model)):
                params["thinking"] = dict(THINKING_SHOWN)
            elif choice.thinking == "off":
                params["thinking"] = thinking_off(choice.model, choice.effort)
            # A turn of the authoring agent is many requests with the same long instructions and tool
            # definitions in front: cached, each request after the first pays a tenth for them. A character's
            # one line is a single short request, below what the provider caches.
            cache = None if choice.job == "voice" else CacheConfig(tools_ttl=True)
            return AnthropicModel(
                client_args={"api_key": key},
                model_id=choice.model,
                max_tokens=choice.max_tokens,
                params=params,
                cache_config=cache,
            )
        case "ollama":
            return OllamaModel(host=choice.base_url, model_id=choice.model)
        case "openai" | "xai" | "compatible":
            client_args: dict[str, Any] = {"api_key": key or "not-needed"}
            if choice.base_url:
                client_args["base_url"] = choice.base_url
            extra: dict[str, Any] = {"max_completion_tokens": choice.max_tokens}
            if choice.effort != "default":
                extra["reasoning_effort"] = choice.effort
            return OpenAIModel(client_args=client_args, model_id=choice.model, params=extra)


async def list_models(provider: ProviderId, base_url: str | None, api_key: SecretStr | None) -> list[str]:
    """The models a provider offers now, by id. Raises with the provider's own words when it refuses."""
    kind = PROVIDERS[provider]
    key = api_key.get_secret_value() if api_key else None
    if kind.needs_key and not key:
        raise ValueError("add an API key first")
    address = base_url or kind.default_url
    if kind.needs_url and not address:
        raise ValueError("add the server's address first")
    match provider:
        case "anthropic":
            async with AsyncAnthropic(api_key=key) as client:
                return sorted([model.id async for model in client.models.list(limit=200)], reverse=True)
        case "ollama":
            async with httpx.AsyncClient(timeout=15) as client:
                reply = await client.get(f"{str(address).rstrip('/')}/api/tags")
                reply.raise_for_status()
                return sorted(str(model["name"]) for model in reply.json().get("models", []))
        case "openai" | "xai" | "compatible":
            async with AsyncOpenAI(api_key=key or "not-needed", base_url=address) as client:
                return sorted([model.id async for model in client.models.list()])
