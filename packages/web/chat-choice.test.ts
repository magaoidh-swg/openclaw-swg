// The Writers' room chat's choice of model (apps/web/src/lib/chat-choice.ts): which providers it offers,
// what a conversation opens with, and what is kept when the provider or the job changes.
import { describe, expect, it } from "vitest";
import { defaultFor, fit, missing, starting, switchJob, switchProvider, usable, type ProviderLike } from "../../apps/web/src/lib/chat-choice.ts";

const provider = (id: string, more: Partial<ProviderLike> = {}): ProviderLike => ({
  id,
  label: id,
  needs_key: true,
  needs_url: false,
  has_key: true,
  base_url: null,
  default_url: null,
  efforts: ["default", "low", "high"],
  thinking: false,
  ...more,
});

const PROVIDERS = [
  provider("anthropic", { efforts: ["default", "low", "medium", "high", "xhigh", "max"], thinking: true }),
  provider("openai", { has_key: false }),
  provider("ollama", { needs_key: false, needs_url: true, has_key: false, base_url: "http://ollama.test:11434", efforts: ["default"] }),
  provider("compatible", { needs_key: false, needs_url: true, has_key: false }),
];
const JOBS = [
  { job: "chat", provider: "ollama", model: "qwen3:14b", effort: "default" },
  { job: "story", provider: "anthropic", model: "claude-opus-5-5", effort: "high" },
  { job: "arc", provider: "anthropic", model: "claude-opus-5-5", effort: "default" },
];

describe("the Writers' room chat's choice of model", () => {
  it("offers only the providers that are set up", () => {
    expect(PROVIDERS.filter(usable).map((p) => p.id)).toEqual(["anthropic", "ollama"]);
    expect(missing({ job: "chat", provider: "openai", model: "gpt-5", effort: "default", thinking: "default" }, PROVIDERS)).toContain("Settings page");
    expect(missing({ job: "chat", provider: "anthropic", model: " ", effort: "default", thinking: "default" }, PROVIDERS)).toBe("Choose a model.");
    expect(missing({ job: "chat", provider: "anthropic", model: "claude-opus-5-5", effort: "default", thinking: "on" }, PROVIDERS)).toBeUndefined();
  });

  it("opens a conversation with what was chosen in it, else the chat job's model from Settings", () => {
    expect(starting(null, JOBS, PROVIDERS)).toEqual({ job: "chat", provider: "ollama", model: "qwen3:14b", effort: "default", thinking: "default" });
    const kept = { job: "story", provider: "anthropic", model: "claude-sonnet-5-5", effort: "max", thinking: "off" };
    expect(starting(kept, JOBS, PROVIDERS)).toEqual(kept);
    // a stored choice from something odd is read as far as it makes sense
    expect(starting({ job: "voice", provider: "anthropic", model: "m" }, JOBS, PROVIDERS)).toEqual({ job: "chat", provider: "anthropic", model: "m", effort: "default", thinking: "default" });
    expect(starting({ provider: "anthropic", model: "" }, JOBS, PROVIDERS)?.model).toBe("qwen3:14b");
    expect(starting(null, [], PROVIDERS)).toBeUndefined();
  });

  it("fits the effort and the thinking switch to the provider", () => {
    const claude = { job: "chat" as const, provider: "anthropic", model: "claude-opus-5-5", effort: "max", thinking: "on" as const };
    expect(fit(claude, PROVIDERS)).toEqual(claude);
    const moved = switchProvider(claude, "ollama", PROVIDERS);
    expect(moved).toEqual({ job: "chat", provider: "ollama", model: "", effort: "default", thinking: "default" });
  });

  it("follows the job's model from Settings when the job changes", () => {
    const chat = starting(null, JOBS, PROVIDERS)!;
    expect(switchJob(chat, "story", JOBS, PROVIDERS)).toEqual({ job: "story", provider: "anthropic", model: "claude-opus-5-5", effort: "high", thinking: "default" });
    expect(defaultFor("arc", [], PROVIDERS)).toBeUndefined();
    expect(switchJob(chat, "arc", [], PROVIDERS)).toEqual({ ...chat, job: "arc" });
  });
});
