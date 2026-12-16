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
type JobId = Literal["chat", "story", "arc", "voice", "answer", "news"]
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
        help="The address of the Ollama server, such as http://my-machine:11434. No key.",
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
        label="Studio chat",
        help="Talking with you in the Studio: questions, themes, events, characters, places.",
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
    "voice": JobKind(
        label="A character answering a player",
        help="One spoken line, each time a player speaks to a character that answers by itself: one placed in the"
        " world, or one in a scene of a story the server runs. Asked often and read at once: use a fast, cheap"
        " model and a low effort.",
        max_tokens=2000,
    ),
    "answer": JobKind(
        label="Answering a player in game",
        help="A name the Names page sets to be answered here, such as Support: the model reads the player's tell,"
        " calls the mode's tools and writes the answer while the player waits. Use a model that calls tools well;"
        " every turn's tokens count against the name's limits.",
        max_tokens=8000,
    ),
    "news": JobKind(
        label="Writing the news",
        help="A headline made by rule, written again as a NewsNet bulletin would put it, when the News page's"
        " switch is on. Each one waits on the News page until you publish it. A short request for each piece of"
        " news, a few a day: a fast, cheap model is enough.",
        max_tokens=2000,
    ),
}

# Jobs the application does not do with a model of its own yet. Shown on the page so that nobody looks for them.
ELSEWHERE: tuple[tuple[str, str], ...] = (
    (
        "The in-game game master",
        "Runs live scenes and answers the names this application does not answer. It is an agent on your agent host"
        " (OpenClaw), and its model is set there.",
    ),
    (
        "A character of a scene the game master stages live, or a placed one that only listens",
        "The in-game game master is woken and answers through it.",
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
    # Where the choice came from: "settings" (the page), "environment" (the server's variables), or "chat" (the
    # person chose it in the Studio's chat, for one conversation).
    source: Literal["settings", "environment", "chat"] = "settings"


class ChatChoice(BaseModel):
    """The model a person chose in the Studio's chat for one conversation. Stored with the conversation."""

    job: JobId = "chat"
    provider: ProviderId
    model: str = Field(min_length=1, max_length=200)
    effort: Effort = "default"
    thinking: Thinking = "default"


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
    """What the server's variables say: one model for every job."""
    provider: ProviderId = settings.model_provider
    return ModelChoice(
        job=job,
        provider=provider,
        model=settings.model_id,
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
    """The model for a job: what the page set for it, else what it set for chat, else the server's variables."""
    saved = jobs.get(job) or jobs.get("chat")
    if saved is None:
        return from_environment(settings, job)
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


def picked(
    settings: Settings, vault: Vault, chosen: ChatChoice, providers: dict[ProviderId, ProviderSaved]
) -> ModelChoice:
    """The model a person chose in the chat. Raises ``ValueError`` with a sentence when it cannot be used.

    The provider must be set up here (a key is never typed in the chat), and the effort and the thinking must be
    ones the provider takes.
    """
    kind = PROVIDERS[chosen.provider]
    if chosen.effort not in kind.efforts:
        raise ValueError(f"{kind.label} takes effort {', '.join(kind.efforts)}")
    if chosen.thinking != "default" and not kind.thinking:
        raise ValueError(f"{kind.label} has no switch for thinking: its effort decides how much it thinks")
    base_url, api_key = reach(settings, vault, chosen.provider, providers)
    if kind.needs_key and api_key is None:
        raise ValueError(f"{kind.label} has no API key: add one on the Settings page")
    if kind.needs_url and not base_url:
        raise ValueError(f"{kind.label} has no address: add one on the Settings page")
    return ModelChoice(
        job=chosen.job,
        provider=chosen.provider,
        model=chosen.model.strip(),
        effort=chosen.effort,
        thinking=chosen.thinking,
        base_url=base_url,
        api_key=api_key,
        max_tokens=JOBS[chosen.job].max_tokens,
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
            if choice.thinking != "default":
                # adaptive: the model decides how long to think, guided by the effort
                params["thinking"] = {"type": "adaptive" if choice.thinking == "on" else "disabled"}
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
