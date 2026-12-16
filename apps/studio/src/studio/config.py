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
    runner: bool = Field(
        default=True,
        description="Run the turns of the names that are answered here (the Names page). Off: they expire.",
    )


def load_settings() -> Settings:
    """Read the settings; raises a validation error that names what is missing."""
    return Settings()  # pyright: ignore[reportCallIssue]  # the fields come from the environment
