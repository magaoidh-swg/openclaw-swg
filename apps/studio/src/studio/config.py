"""Settings of the studio service, read from the environment."""

from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

type ModelProvider = Literal["anthropic", "openai", "xai", "ollama"]


class Settings(BaseSettings):
    """Every setting is an environment variable named STUDIO_<FIELD>."""

    model_config = SettingsConfigDict(env_prefix="STUDIO_", extra="ignore")

    database_url: str = Field(description="The PostgreSQL the game master service also uses.")
    core_url: str = Field(
        default="http://core:8080",
        description="The game master service: its /mcp is the agent's tools, its /api/me checks a web session.",
    )
    mcp_token: SecretStr = Field(description="The bearer token of the game master's author role.")
    runner_key: SecretStr | None = Field(
        default=None,
        description="The runner's own key (#283): /runner on the game master service, and this service's own"
        " routes the game master service calls (voice, news, scenario turns). Unset or empty: the author token,"
        " as before, with a warning on the Settings page.",
    )

    model_provider: ModelProvider = "anthropic"
    model_id: str = Field(
        default="",
        description="One model for every job. Empty: each job's recommended model of the provider (models.RECOMMENDED);"
        " a local provider has none, so it needs one named.",
    )
    model_api_key: SecretStr | None = Field(default=None, description="For anthropic, openai and xai.")
    model_base_url: str | None = Field(default=None, description="For ollama, or an OpenAI-compatible server.")
    model_max_tokens: int = Field(default=16000, description="A story with every line of its scenes is long.")

    server_name: str = Field(default="this server", description="How the agent names the game server to a person.")
    history_limit: int = Field(default=40, description="Most earlier messages of a conversation sent to the model.")
    form_wait_s: float = Field(
        default=120.0,
        gt=0,
        description="How long a turn that fills a form waits for the page's answer to a form tool before it ends.",
    )
    runner: bool = Field(
        default=True,
        description="Run the turns of the names of the Agents page. Off: they expire.",
    )


# What the Settings page says while the author token is also the runner's key.
RUNNER_KEY_SHARED = (
    "The runner has no key of its own: the author token also claims players' turns and reads their"
    " conversations, so a program given it to write drafts could answer players. Set GM_RUNNER_KEY in .env"
    " (openssl rand -hex 32) and recreate core and studio: the compose file gives it to both."
)


def runner_secret(settings: Settings) -> str:
    """The key for /runner and this service's own routes: the runner's own, or the author token while none is set."""
    own = settings.runner_key.get_secret_value().strip() if settings.runner_key else ""
    return own or settings.mcp_token.get_secret_value()


def runner_key_shared(settings: Settings) -> bool:
    """True while the author token is also the runner's key."""
    return not (settings.runner_key and settings.runner_key.get_secret_value().strip())


def load_settings() -> Settings:
    """Read the settings; raises a validation error that names what is missing."""
    return Settings()  # pyright: ignore[reportCallIssue]  # the fields come from the environment
