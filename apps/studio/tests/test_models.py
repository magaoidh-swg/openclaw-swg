"""Which model does which job: the choice, the key at rest, and what reaches the provider."""

from typing import Any, cast

import pytest
from pydantic import SecretStr

from studio.config import Settings
from studio.models import (
    JOBS,
    PROVIDERS,
    ChatChoice,
    JobId,
    JobSaved,
    ModelChoice,
    ProviderId,
    ProviderSaved,
    Vault,
    build_model,
    choose,
    from_environment,
    hint,
    list_models,
    picked,
)

SETTINGS = Settings(
    database_url="postgresql://unused",
    mcp_token=SecretStr("t" * 32),
    model_provider="ollama",
    model_id="qwen3:14b",
    model_base_url="http://ollama:11434",
)


def test_a_key_is_sealed_at_rest_and_only_its_end_is_shown() -> None:
    vault = Vault(SecretStr("a secret the service holds"))
    sealed = vault.seal("sk-ant-api03-abcdefghijklmnop")
    assert "abcdefgh" not in sealed
    opened = vault.open(sealed)
    assert opened is not None
    assert opened.get_secret_value() == "sk-ant-api03-abcdefghijklmnop"
    assert hint(opened) == "…mnop"
    assert hint(SecretStr("short")) == "set"
    assert hint(None) is None
    # a key sealed with another secret (the token was changed) reads as no key, not as an error
    assert Vault(SecretStr("another secret")).open(sealed) is None
    assert vault.open(None) is None
    assert vault.open("not a sealed key") is None


def test_a_job_uses_what_the_page_chose_then_the_chat_model_then_the_environment() -> None:
    vault = Vault(SETTINGS.mcp_token)
    nothing = choose(SETTINGS, vault, "story", {}, {})
    assert (nothing.provider, nothing.model, nothing.base_url, nothing.source) == (
        "ollama",
        "qwen3:14b",
        "http://ollama:11434",
        "environment",
    )
    assert nothing.max_tokens == JOBS["story"].max_tokens
    providers: dict[ProviderId, ProviderSaved] = {
        "anthropic": ProviderSaved(id="anthropic", key=vault.seal("sk-ant-api03-abcdefghijklmnop")),
        "xai": ProviderSaved(id="xai", key=vault.seal("xai-abcdefghijklmnop")),
    }
    jobs: dict[JobId, JobSaved] = {
        "chat": JobSaved(job="chat", provider="xai", model="grok-4", effort="low"),
        "story": JobSaved(job="story", provider="anthropic", model="claude-sonnet-5-5", effort="high"),
    }
    story = choose(SETTINGS, vault, "story", jobs, providers)
    assert (story.provider, story.model, story.effort, story.source) == (
        "anthropic",
        "claude-sonnet-5-5",
        "high",
        "settings",
    )
    assert story.api_key is not None
    assert story.api_key.get_secret_value().endswith("mnop")
    # an arc has nothing of its own: it follows the chat job, with xAI's own address
    arc = choose(SETTINGS, vault, "arc", jobs, providers)
    assert (arc.provider, arc.model, arc.base_url) == ("xai", "grok-4", "https://api.x.ai/v1")
    # the server's own provider keeps its address until the page sets another
    local: dict[JobId, JobSaved] = {"story": JobSaved(job="story", provider="ollama", model="gpt-oss:20b")}
    assert choose(SETTINGS, vault, "story", local, {}).base_url == "http://ollama:11434"
    moved: dict[ProviderId, ProviderSaved] = {"ollama": ProviderSaved(id="ollama", base_url="http://other:11434")}
    assert choose(SETTINGS, vault, "story", local, moved).base_url == "http://other:11434"
    # an effort the provider does not have is not sent
    odd: dict[JobId, JobSaved] = {"chat": JobSaved(job="chat", provider="xai", model="grok-4", effort="max")}
    assert choose(SETTINGS, vault, "chat", odd, providers).effort == "default"


def test_the_effort_reaches_the_provider_in_its_own_words() -> None:
    claude = build_model(
        ModelChoice(
            job="story", provider="anthropic", model="claude-sonnet-5-5", effort="high", api_key=SecretStr("k" * 20)
        )
    )
    request = cast("Any", claude).format_request([{"role": "user", "content": [{"text": "hi"}]}], None, "sys")
    assert request["model"] == "claude-sonnet-5-5"
    assert request["output_config"] == {"effort": "high"}
    plain = build_model(
        ModelChoice(job="chat", provider="anthropic", model="claude-sonnet-5-5", api_key=SecretStr("k" * 20))
    )
    assert "output_config" not in cast("Any", plain).format_request([{"role": "user", "content": [{"text": "hi"}]}])
    grok = build_model(
        ModelChoice(
            job="chat",
            provider="xai",
            model="grok-4",
            effort="low",
            base_url="https://api.x.ai/v1",
            api_key=SecretStr("k" * 20),
        )
    )
    sent = cast("Any", grok).format_request([{"role": "user", "content": [{"text": "hi"}]}], None, "sys")
    assert sent["reasoning_effort"] == "low"
    assert sent["max_completion_tokens"] == 16000


def test_a_model_that_cannot_be_called_says_what_is_missing() -> None:
    with pytest.raises(ValueError, match="has no API key: add one on the Settings page"):
        build_model(ModelChoice(job="chat", provider="anthropic", model="claude-sonnet-5-5"))
    with pytest.raises(ValueError, match="has no address"):
        build_model(ModelChoice(job="chat", provider="ollama", model="qwen3:14b"))
    with pytest.raises(ValueError, match="no model is chosen for studio chat"):
        build_model(ModelChoice(job="chat", provider="ollama", model="", base_url="http://ollama:11434"))
    assert from_environment(SETTINGS, "chat").source == "environment"
    assert set(PROVIDERS) == {"anthropic", "openai", "xai", "compatible", "ollama"}


async def test_models_are_not_asked_for_without_what_the_provider_needs() -> None:
    with pytest.raises(ValueError, match="add an API key first"):
        await list_models("anthropic", None, None)
    with pytest.raises(ValueError, match="add the server's address first"):
        await list_models("ollama", None, None)


def test_claude_caches_the_instructions_and_tools_of_a_long_turn_and_not_a_single_line() -> None:
    def cache_of(job: JobId) -> object:
        choice = ModelChoice(job=job, provider="anthropic", model="claude-sonnet-5-5", api_key=SecretStr("k" * 20))
        return build_model(choice).get_config().get("cache_config")

    assert cache_of("story") is not None
    assert cache_of("chat") is not None
    assert cache_of("voice") is None


def test_thinking_reaches_claude_as_its_own_switch() -> None:
    def sent(thinking: Any) -> dict[str, Any]:
        model = build_model(
            ModelChoice(
                job="chat",
                provider="anthropic",
                model="claude-opus-5-5",
                thinking=thinking,
                api_key=SecretStr("k" * 20),
            )
        )
        return cast("Any", model).format_request([{"role": "user", "content": [{"text": "hi"}]}], None, "sys")

    assert sent("on")["thinking"] == {"type": "adaptive"}
    assert sent("off")["thinking"] == {"type": "disabled"}
    assert "thinking" not in sent("default")


def test_a_choice_made_in_the_chat_is_checked_against_the_provider() -> None:
    vault = Vault(SecretStr("s" * 32))
    providers: dict[ProviderId, ProviderSaved] = {
        "anthropic": ProviderSaved(id="anthropic", key=vault.seal("sk-ant-" + "k" * 20)),
    }
    made = picked(
        SETTINGS,
        vault,
        ChatChoice(job="arc", provider="anthropic", model=" claude-opus-5-5 ", effort="xhigh", thinking="off"),
        providers,
    )
    assert (made.job, made.model, made.effort, made.thinking, made.source) == (
        "arc",
        "claude-opus-5-5",
        "xhigh",
        "off",
        "chat",
    )
    assert made.max_tokens == JOBS["arc"].max_tokens
    assert made.api_key is not None
    # the server's own Ollama is reached at the address its variables give
    local = picked(SETTINGS, vault, ChatChoice(provider="ollama", model="qwen3:14b"), providers)
    assert local.base_url == "http://ollama:11434"
    with pytest.raises(ValueError, match="takes effort"):
        picked(SETTINGS, vault, ChatChoice(provider="ollama", model="qwen3:14b", effort="high"), providers)
    with pytest.raises(ValueError, match="no switch for thinking"):
        picked(SETTINGS, vault, ChatChoice(provider="ollama", model="qwen3:14b", thinking="on"), providers)
    with pytest.raises(ValueError, match="no API key"):
        picked(SETTINGS, vault, ChatChoice(provider="openai", model="gpt-5"), providers)
