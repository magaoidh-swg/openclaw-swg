// The Writers' room chat's choice as the composer shows it (apps/web/src/lib/composer-choice.ts, #483): what each of the
// two controls reads as, what the model's menu offers, where a problem is said, and that changing each of the five
// things changes that one and what follows from it, for the conversation that is open.
import { describe, expect, it } from "vitest";
import { EFFORT_WORDS, MAKING, THINKING_WORDS, missing, starting, switchJob, switchProvider, type ChatChoice, type ProviderLike } from "../../apps/web/src/lib/chat-choice.ts";
import { MAKING_CHOICES, NOTHING_CHOSEN, SEASON, THINKING_CHOICES, effortWord, inMenu, jobOf, makingLabel, modelLabel, modelName, offered, onlyProvider, problemLine, shown } from "../../apps/web/src/lib/composer-choice.ts";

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
  provider("anthropic", { label: "Anthropic", efforts: ["default", "low", "medium", "high", "xhigh", "max"], thinking: true }),
  provider("openai", { label: "OpenAI", has_key: false }),
  provider("ollama", { needs_key: false, needs_url: true, has_key: false, base_url: "http://ollama.test:11434", efforts: ["default"] }),
];
const JOBS = [
  { job: "chat", provider: "anthropic", model: "claude-sonnet-5-5", effort: "low" },
  { job: "story", provider: "anthropic", model: "claude-opus-5-5", effort: "high" },
  { job: "arc", provider: "ollama", model: "qwen3:14b", effort: "default" },
];
const chat = (): ChatChoice => starting(null, JOBS, PROVIDERS)!;

describe("the Writers' room chat's choice in the composer", () => {
  it("reads the model's control as the model and its effort", () => {
    expect(modelLabel(chat(), PROVIDERS)).toEqual({ model: "claude-sonnet-5-5", effort: "Low", text: "claude-sonnet-5-5 · Low", unset: false });
    expect(modelLabel({ ...chat(), effort: "xhigh" }, PROVIDERS).text).toBe("claude-sonnet-5-5 · Extra high");
    // the provider's own effort is not named, and neither is one of a provider that takes none
    expect(modelLabel({ ...chat(), effort: "default" }, PROVIDERS)).toEqual({ model: "claude-sonnet-5-5", effort: undefined, text: "claude-sonnet-5-5", unset: false });
    expect(modelLabel({ ...chat(), provider: "ollama", model: "qwen3:14b", effort: "low" }, PROVIDERS).text).toBe("qwen3:14b");
    // an effort the provider does not take is not shown as if it were sent
    expect(modelLabel({ ...chat(), provider: "openai", model: "gpt-5", effort: "max" }, PROVIDERS).text).toBe("gpt-5");
    // a model typed with spaces around it reads as it is sent
    expect(modelLabel({ ...chat(), model: "  my-model " }, PROVIDERS).model).toBe("my-model");
  });

  it("says on the control itself that a model is still to be chosen", () => {
    for (const nothing of [undefined, NOTHING_CHOSEN, switchProvider(chat(), "ollama", PROVIDERS), { ...chat(), model: "  " }]) {
      expect(modelLabel(nothing, PROVIDERS)).toEqual({ model: "Choose a model", text: "Choose a model", unset: true });
      expect(modelName(nothing, PROVIDERS)).toBe("Model: Choose a model");
    }
  });

  it("names the control for a screen reader with the effort and the thinking in words", () => {
    expect(modelName(chat(), PROVIDERS)).toBe("Model: claude-sonnet-5-5, low effort");
    expect(modelName({ ...chat(), thinking: "off" }, PROVIDERS)).toBe("Model: claude-sonnet-5-5, low effort, thinking off");
    expect(modelName({ ...chat(), effort: "default", thinking: "on" }, PROVIDERS)).toBe("Model: claude-sonnet-5-5, thinking on");
    expect(modelName({ ...chat(), provider: "ollama", model: "qwen3:14b", effort: "default" }, PROVIDERS)).toBe("Model: qwen3:14b");
  });

  it("has a word for every effort and every thinking switch the chat knows", () => {
    for (const effort of Object.keys(EFFORT_WORDS)) {
      expect(effortWord(effort), effort).not.toBe(effort);
      // the same step as the chat's own word for it, without the word the label already says
      expect(EFFORT_WORDS[effort].toLowerCase(), effort).toBe(`${effortWord(effort).toLowerCase()} effort`);
    }
    expect(effortWord("turbo")).toBe("turbo");
    expect(THINKING_CHOICES.map((t) => t.value).sort()).toEqual(Object.keys(THINKING_WORDS).sort());
  });

  it("offers each job with what it is for, and a season last", () => {
    expect(MAKING_CHOICES.map((m) => m.label)).toEqual(["Anything", "A story", "An arc", "A season"]);
    for (const m of MAKING) {
      expect(MAKING_CHOICES.find((c) => c.value === m.job)?.about).toBe(m.hint);
      expect(jobOf(m.job)).toBe(m.job);
      expect(makingLabel({ ...chat(), job: m.job })).toBe(m.label);
    }
    for (const c of MAKING_CHOICES) expect(c.about, c.label).toMatch(/\.$/);
    // a season is a form, not a job: no choice is kept for it
    expect(MAKING_CHOICES.at(-1)?.value).toBe(SEASON);
    expect(jobOf(SEASON)).toBeUndefined();
    expect(makingLabel(undefined)).toBe("Anything");
  });

  it("offers the providers that are set up, and the conversation's own", () => {
    expect(offered(chat(), PROVIDERS).map((p) => p.id)).toEqual(["anthropic", "ollama"]);
    expect(offered({ ...chat(), provider: "openai" }, PROVIDERS).map((p) => p.id)).toEqual(["anthropic", "openai", "ollama"]);
    expect(offered(undefined, PROVIDERS).map((p) => p.id)).toEqual(["anthropic", "ollama"]);
  });

  it("shows the one provider set up as text, not as a choice (#190)", () => {
    // two are set up: the provider is a choice
    expect(onlyProvider(chat(), PROVIDERS)).toBeUndefined();
    const one = [PROVIDERS[0], PROVIDERS[1], { ...PROVIDERS[2], base_url: null }];
    expect(onlyProvider(chat(), one)?.id).toBe("anthropic");
    expect(onlyProvider(undefined, one)?.id).toBe("anthropic");
    // nothing chosen yet: the menu works on that provider, so its models are listed at once
    expect(inMenu(undefined, one)).toEqual({ ...NOTHING_CHOSEN, provider: "anthropic" });
    expect(inMenu(chat(), one)).toEqual(chat());
    expect(inMenu(undefined, PROVIDERS)).toEqual(NOTHING_CHOSEN);
    // a conversation on a provider no longer set up still gets the choice, to move to the one that is
    expect(onlyProvider({ ...chat(), provider: "openai" }, one)).toBeUndefined();
  });

  it("shows an effort and thinking only where the provider takes them", () => {
    expect(shown(chat(), PROVIDERS)).toEqual({ model: true, effort: ["default", "low", "medium", "high", "xhigh", "max"], thinking: true });
    expect(shown({ ...chat(), provider: "ollama" }, PROVIDERS)).toEqual({ model: true, effort: [], thinking: false });
    expect(shown({ ...chat(), provider: "openai" }, PROVIDERS)).toEqual({ model: true, effort: ["default", "low", "high"], thinking: false });
    // nothing chosen: the provider comes first, and nothing else is asked yet
    expect(shown(NOTHING_CHOSEN, PROVIDERS)).toEqual({ model: false, effort: [], thinking: false });
    expect(shown(undefined, PROVIDERS)).toEqual({ model: false, effort: [], thinking: false });
  });

  it("says a provider that is not set up beside the composer, and nothing the control already says", () => {
    const openai = { ...chat(), provider: "openai", model: "gpt-5" };
    expect(problemLine(openai, PROVIDERS)).toBe("OpenAI is not set up: add its key or address on the Settings page.");
    expect(problemLine(openai, PROVIDERS)).toBe(missing(openai, PROVIDERS));
    expect(problemLine(chat(), PROVIDERS)).toBeUndefined();
    // a model still to be chosen stops a send too, and the control says it
    const moved = switchProvider(chat(), "ollama", PROVIDERS);
    expect(missing(moved, PROVIDERS)).toBe("Choose a model.");
    expect(problemLine(moved, PROVIDERS)).toBeUndefined();
    expect(problemLine(undefined, PROVIDERS)).toBeUndefined();
    expect(problemLine(NOTHING_CHOSEN, PROVIDERS)).toBeUndefined();
  });

  it("changes one thing with each control, and what follows from it", () => {
    const before = chat();
    // what I am making: the job, and the model of that job from Settings as a new conversation would start
    const story = switchJob(before, jobOf("story")!, JOBS, PROVIDERS);
    expect(story).toEqual({ job: "story", provider: "anthropic", model: "claude-opus-5-5", effort: "high", thinking: "default" });
    expect(makingLabel(story)).toBe("A story");
    expect(modelLabel(story, PROVIDERS).text).toBe("claude-opus-5-5 · High");
    // the provider: the model is chosen next, and the effort and thinking fit the new one
    const moved = switchProvider({ ...before, thinking: "on" }, "ollama", PROVIDERS);
    expect(moved).toEqual({ job: "chat", provider: "ollama", model: "", effort: "default", thinking: "default" });
    // the model, the effort and thinking: that one alone
    expect({ ...before, model: "claude-haiku-5-5" }).toEqual({ job: "chat", provider: "anthropic", model: "claude-haiku-5-5", effort: "low", thinking: "default" });
    expect(modelLabel({ ...before, effort: "high" }, PROVIDERS).text).toBe("claude-sonnet-5-5 · High");
    expect(modelLabel({ ...before, thinking: "off" }, PROVIDERS).text).toBe("claude-sonnet-5-5 · Low");
    // from nothing chosen, a provider starts the choice
    expect(switchProvider(NOTHING_CHOSEN, "anthropic", PROVIDERS)).toEqual({ job: "chat", provider: "anthropic", model: "", effort: "default", thinking: "default" });
    // the choice given was not changed in place: another conversation's is its own
    expect(before).toEqual(chat());
  });
});
