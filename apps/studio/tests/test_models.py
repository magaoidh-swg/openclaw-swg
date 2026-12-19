"""Which model does which job: the choice, the key at rest, and what reaches the provider."""

import json
from typing import Any, cast

import pytest
from pydantic import SecretStr

from studio.config import Settings
from studio.models import (
    JOBS,
    PROVIDERS,
    AgentSaved,
    ChatChoice,
    JobId,
    JobSaved,
    ModelChoice,
    ProviderId,
    ProviderSaved,
    Recommended,
    Vault,
    build_model,
    choose,
    choose_for_agent,
    from_environment,
    hint,
    hosted_at_standard_endpoint,
    list_models,
    picked,
    recommended,
    recommended_agent,
    thinking_off,
    thinks_by_default,
    too_small,
)

SETTINGS = Settings(
    database_url="postgresql://unused",
    mcp_token=SecretStr("t" * 32),
    model_provider="ollama",
    model_id="qwen3:14b",
    model_base_url="http://ollama:11434",
)


def test_a_provider_is_hosted_only_at_its_own_standard_endpoint() -> None:
    """#481 review: the Writer proposes a job's model only on a hosted provider at its standard endpoint. An OpenAI or
    xAI key sent to another address may reach a model on the person's own machine, and a local provider is never one."""
    assert hosted_at_standard_endpoint("anthropic", None)
    assert hosted_at_standard_endpoint("openai", None)
    assert hosted_at_standard_endpoint("xai", "https://api.x.ai/v1")
    assert not hosted_at_standard_endpoint("openai", "http://my-machine:8000/v1")
    assert not hosted_at_standard_endpoint("xai", "http://my-machine:8000/v1")
    assert not hosted_at_standard_endpoint("anthropic", "http://my-machine:8000")
    assert not hosted_at_standard_endpoint("ollama", None)
    assert not hosted_at_standard_endpoint("ollama", "http://ollama:11434")
    assert not hosted_at_standard_endpoint("compatible", "https://api.openai.com/v1")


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


def test_an_agent_runs_on_its_own_model_else_on_the_answer_job() -> None:
    vault = Vault(SETTINGS.mcp_token)
    providers: dict[ProviderId, ProviderSaved] = {
        "anthropic": ProviderSaved(id="anthropic", key=vault.seal("sk-ant-api03-abcdefghijklmnop")),
    }
    jobs: dict[JobId, JobSaved] = {
        "answer": JobSaved(job="answer", provider="anthropic", model="claude-haiku-5-5", effort="low"),
    }
    agents = {
        "gamemaster": AgentSaved(role="gamemaster", provider="anthropic", model="claude-sonnet-5-5", effort="low"),
        "staff": AgentSaved(role="staff", provider="anthropic", model="claude-haiku-5-5", effort="xhigh"),
    }
    game_master = choose_for_agent(SETTINGS, vault, "gamemaster", agents, jobs, providers)
    assert (game_master.job, game_master.model, game_master.effort, game_master.source) == (
        "answer",
        "claude-sonnet-5-5",
        "low",
        "agent",
    )
    assert game_master.max_tokens == JOBS["answer"].max_tokens
    assert game_master.api_key is not None
    # an agent with no model of its own is the job's, as every turn was before
    support = choose_for_agent(SETTINGS, vault, "support", agents, jobs, providers)
    assert (support.model, support.source) == ("claude-haiku-5-5", "settings")
    assert support == choose(SETTINGS, vault, "answer", jobs, providers)
    # and with nothing chosen anywhere, the server's variables
    assert choose_for_agent(SETTINGS, vault, "support", {}, {}, {}).source == "environment"
    # an effort the provider does not take is not sent
    odd = {"staff": AgentSaved(role="staff", provider="xai", model="grok-4.3", effort="max")}
    assert choose_for_agent(SETTINGS, vault, "staff", odd, jobs, providers).effort == "default"
    # the recommendation follows the agent's work: the Game Master writes alone, Support's plan is approved by a person
    assert recommended_agent("gamemaster", {"anthropic"}) == Recommended(
        provider="anthropic", model="claude-sonnet-5-5", effort="low"
    )
    assert recommended_agent("support", {"anthropic", "xai"}) == Recommended(
        provider="anthropic", model="claude-haiku-5-5", effort="low"
    )
    assert recommended_agent("staff", {"xai"}) == Recommended(provider="xai", model="grok-4.3", effort="default")
    assert recommended_agent("gamemaster", {"ollama"}) is None
    assert recommended_agent("author", {"anthropic"}) is None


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
    with pytest.raises(ValueError, match="no model is chosen for writers' room chat"):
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
    def sent(thinking: Any, name: str = "claude-opus-5-5") -> dict[str, Any]:
        model = build_model(
            ModelChoice(
                job="chat",
                provider="anthropic",
                model=name,
                thinking=thinking,
                api_key=SecretStr("k" * 20),
            )
        )
        return cast("Any", model).format_request([{"role": "user", "content": [{"text": "hi"}]}], None, "sys")

    # whenever the model thinks, its summary is asked for: without it the thinking comes back empty (#470)
    shown = {"type": "adaptive", "display": "summarized"}
    assert sent("on")["thinking"] == shown
    # left to the model: one that thinks by itself is asked for the summary of what it thinks anyway
    for name in (
        "claude-opus-5-5",
        "claude-sonnet-5-5",
        "claude-sonnet-5-5-20261101",
        "claude-haiku-5-5",
        "claude-fable-5-2",
    ):
        assert thinks_by_default(name)
        assert sent("default", name)["thinking"] == shown
    # and one that thinks only when told is sent nothing, so "default" never makes a model think more
    for name in ("claude-opus-4-8", "claude-sonnet-4-6", "a-model-nobody-knows"):
        assert not thinks_by_default(name)
        assert "thinking" not in sent("default", name)
        assert sent("on", name)["thinking"] == shown
    # never a budget
    assert "budget_tokens" not in json.dumps(sent("on"))
    # Claude Opus 5.5 always thinks: "off" is refused before anything is sent, not sent and refused by the provider
    with pytest.raises(ValueError, match="always thinks"):
        sent("off")


def test_thinking_off_is_sent_as_each_claude_model_takes_it() -> None:
    assert thinking_off("claude-haiku-5-5", "low") == {"type": "disabled"}
    assert thinking_off("claude-sonnet-5-5", "high") == {"type": "between_tools"}
    assert thinking_off("claude-sonnet-5-5-20261101", "default") == {"type": "between_tools"}
    assert thinking_off("claude-sonnet-4-6", "max") == {"type": "disabled"}
    for model, effort in (("claude-haiku-5-5", "xhigh"), ("claude-sonnet-5-5", "max"), ("claude-opus-5", "max")):
        with pytest.raises(ValueError, match="only at effort high or below"):
            thinking_off(model, effort)
    for model in ("claude-opus-5-5", "claude-fable-5-2", "claude-mythos-5-1"):
        with pytest.raises(ValueError, match="always thinks"):
            thinking_off(model, "low")


def test_the_recommended_set_up_is_a_hosted_model_and_never_a_local_one() -> None:
    claude: set[ProviderId] = {"anthropic", "ollama"}
    answer = recommended("answer", claude)
    assert answer is not None
    assert (answer.provider, answer.model, answer.effort) == ("anthropic", "claude-haiku-5-5", "low")
    story = recommended("story", claude)
    assert story is not None
    assert (story.model, story.effort) == ("claude-sonnet-5-5", "low")
    grok = recommended("chat", {"xai"})
    assert grok is not None
    assert grok.provider == "xai"
    # Claude first when both keys are set; nothing for a local provider alone
    assert recommended("chat", {"xai", "anthropic"}) == recommended("chat", {"anthropic"})
    assert recommended("answer", {"ollama", "compatible"}) is None
    # with no model named, the server's variables give each job its recommended model; a local one gives none
    bare = Settings(database_url="postgresql://unused", mcp_token=SecretStr("t" * 32))
    assert (bare.model_provider, bare.model_id) == ("anthropic", "")
    voice = from_environment(bare, "voice")
    assert (voice.provider, voice.model, voice.effort) == ("anthropic", "claude-haiku-5-5", "low")
    # the documented set-up: no key in the variables, the key entered on the Settings page, no job chosen there
    vault = Vault(bare.mcp_token)
    keyed: dict[ProviderId, ProviderSaved] = {
        "anthropic": ProviderSaved(id="anthropic", key=vault.seal("sk-ant-" + "k" * 20))
    }
    ready = choose(bare, vault, "answer", {}, keyed)
    assert (ready.model, ready.effort, ready.source) == ("claude-haiku-5-5", "low", "environment")
    assert ready.api_key is not None
    assert ready.api_key.get_secret_value() == "sk-ant-" + "k" * 20
    local = Settings(database_url="postgresql://unused", mcp_token=SecretStr("t" * 32), model_provider="ollama")
    with pytest.raises(ValueError, match="no model is chosen"):
        build_model(from_environment(local, "answer").model_copy(update={"base_url": "http://ollama:11434"}))


def test_a_model_known_to_be_too_small_is_named_for_the_jobs_it_failed() -> None:
    for model in ("qwen3:14b", "QWEN3:8b", "qwen3:14b-q8_0", "qwen3"):
        assert (too_small(model, "answer") or "").startswith("Known to be too small for this job: qwen3 14b")
    assert too_small("qwen3:14b", "story") is not None
    # a character's line and a headline call no tools
    assert too_small("qwen3:14b", "voice") is None
    assert too_small("gpt-oss:20b", "arc") is not None
    assert too_small("gpt-oss:20b", "answer") is None
    assert too_small("qwen3:32b", "answer") is None
    assert too_small("claude-haiku-5-5", "answer") is None


def test_a_choice_made_in_the_chat_is_checked_against_the_provider() -> None:
    vault = Vault(SecretStr("s" * 32))
    providers: dict[ProviderId, ProviderSaved] = {
        "anthropic": ProviderSaved(id="anthropic", key=vault.seal("sk-ant-" + "k" * 20)),
    }
    made = picked(
        SETTINGS,
        vault,
        ChatChoice(job="arc", provider="anthropic", model=" claude-sonnet-5-5 ", effort="high", thinking="off"),
        providers,
    )
    assert (made.job, made.model, made.effort, made.thinking, made.source) == (
        "arc",
        "claude-sonnet-5-5",
        "high",
        "off",
        "chat",
    )
    # a model that cannot turn thinking off is refused in the chat with a sentence, before a request is made
    with pytest.raises(ValueError, match="claude-opus-5-5 always thinks"):
        picked(SETTINGS, vault, ChatChoice(provider="anthropic", model=" claude-opus-5-5 ", thinking="off"), providers)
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


def test_every_part_of_a_choice_made_in_the_chat_is_refused_with_one_sentence() -> None:
    """What the page never offers is still refused by the service, in a sentence that says nothing of what was sent."""
    vault = Vault(SecretStr("s" * 32))
    providers: dict[ProviderId, ProviderSaved] = {
        "anthropic": ProviderSaved(id="anthropic", key=vault.seal("sk-ant-" + "k" * 20)),
    }
    good = {"job": "chat", "provider": "anthropic", "model": "claude-haiku-5-5", "effort": "low", "thinking": "on"}
    assert picked(SETTINGS, vault, ChatChoice.model_validate(good), providers).source == "chat"
    for bad, words in [
        ({"provider": "made-up-provider"}, "there is no such provider"),
        ({"provider": ""}, "there is no such provider"),
        ({"model": "   "}, "no model is chosen"),
        ({"effort": "ultra"}, "takes effort default, low, medium, high, xhigh, max"),
        ({"thinking": "maybe"}, "thinking is on, off or the model's default"),
        ({"job": "voice"}, "what you are making must be"),
        ({"job": "answer"}, "what you are making must be"),
    ]:
        with pytest.raises(ValueError, match=words) as refused:
            picked(SETTINGS, vault, ChatChoice.model_validate(good | bad), providers)
        said = str(refused.value)
        assert "\n" not in said
        assert said.count(". ") == 0, said
        for value in bad.values():
            if value.strip():
                assert value not in said, said
