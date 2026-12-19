// The Writer's panel (apps/web/src/lib/writer-panel.ts, #481): what a browser keeps of it, where it is shown, what a
// request carries with and without a form, and which ask a suggestion's own tools belong to.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ChatChoice, JobLike, ProviderLike } from "../../apps/web/src/lib/chat-choice.ts";
import { DOCKED_FROM, askLine, atForm, docked, formChoice, keptAs, keptFrom, lastAsk, panelOn, turnOf, writerOwner } from "../../apps/web/src/lib/writer-panel.ts";

it("reuses a Writer owner after reload and gives a fresh tab its own owner", () => {
  const tab = () => {
    const saved = new Map<string, string>();
    return { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => { saved.set(key, value); } };
  };
  const first = tab();
  const owner = writerOwner(() => first);
  expect(owner).toMatch(/^[0-9a-f]{32}$/);
  expect(writerOwner(() => first)).toBe(owner);
  expect(writerOwner(tab)).not.toBe(owner);
  expect(writerOwner(() => { throw new Error("Storage blocked"); })).toMatch(/^[0-9a-f]{32}$/);
});

const provider = (id: string): ProviderLike => ({ id, label: id, needs_key: true, needs_url: false, has_key: true, base_url: null, default_url: null, efforts: ["default", "low", "high"], thinking: id === "anthropic" });
const PROVIDERS = [provider("anthropic"), provider("openai")];
const JOBS: JobLike[] = [
  { job: "chat", provider: "anthropic", model: "small-model", effort: "low" },
  { job: "story", provider: "anthropic", model: "large-model", effort: "high" },
  { job: "arc", provider: "openai", model: "other-model", effort: "default" },
];
const MINE: ChatChoice = { job: "chat", provider: "openai", model: "my-model", effort: "high", thinking: "default" };
const ID = "0123456789abcdef0123456789abcdef";

describe("what a browser keeps of the panel", () => {
  it("is whether it is open and the conversation it talks in, and nothing a server holds", () => {
    expect(keptFrom(keptAs({ open: true, conversation: ID }))).toEqual({ open: true, conversation: ID });
    expect(keptFrom(keptAs({ open: false }))).toEqual({ open: false });
  });

  it("starts closed with no conversation when nothing was kept, or what was kept cannot be read", () => {
    for (const stored of [null, undefined, "", "{", "[]", "true", '"open"']) expect(keptFrom(stored)).toEqual({ open: false });
  });

  it("drops a conversation that is not an id of the Studio's: it is put into an address", () => {
    for (const conversation of ["../settings", "abc", `${ID}0`, ID.toUpperCase(), 7, null]) {
      expect(keptFrom(JSON.stringify({ open: true, conversation }))).toEqual({ open: true });
    }
    expect(keptFrom(JSON.stringify({ open: "yes", conversation: ID }))).toEqual({ open: false, conversation: ID });
  });
});

describe("where the panel is shown", () => {
  it("is on every page except the Writers' room, which holds the same conversation at full width", () => {
    for (const path of ["/", "/lore", "/lore/new", "/lore/abc", "/news", "/settings", "/authors", "/activity"]) expect(panelOn(path), path).toBe(true);
    for (const path of ["/author", "/author/", `/author/${ID}`]) expect(panelOn(path), path).toBe(false);
  });

  it("stands beside the page from the width its classes dock it at, and over the page below", () => {
    expect(docked(DOCKED_FROM)).toBe(true);
    expect(docked(1920)).toBe(true);
    expect(docked(DOCKED_FROM - 1)).toBe(false);
    expect(docked(390)).toBe(false);
    // Tailwind's xl is 80rem, 1280 pixels at the browser's own font size: the panel's classes dock it there
    expect(DOCKED_FROM).toBe(1280);
    const panel = readFileSync(new URL("../../apps/web/src/components/writer-panel.tsx", import.meta.url), "utf8");
    expect(panel).toContain("xl:sticky");
    expect(panel).not.toMatch(/\b(lg|2xl):sticky/);
  });
});

describe("what a request to the Studio carries", () => {
  it("is the person's choice of what they are making and of the model, on a page with no form", () => {
    expect(turnOf({ conversation: ID, choice: MINE })).toEqual({ conversation: ID, job: "chat", choice: MINE });
    expect(turnOf({ conversation: ID, choice: { ...MINE, job: "arc" } }).job).toBe("arc");
  });

  it("is the job's model from Settings when nothing can be chosen, or no model is chosen yet", () => {
    expect(turnOf({ conversation: ID, choice: undefined })).toEqual({ conversation: ID, job: "chat" });
    expect(turnOf({ conversation: ID, choice: { ...MINE, model: "  " } })).toEqual({ conversation: ID, job: "chat" });
    expect(turnOf({ conversation: ID, choice: { ...MINE, model: " my-model " } }).choice?.model).toBe("my-model");
  });

  it("is the form and the form's job, on a page with a form", () => {
    const shown = { kind: "story", entry: "story-1", fields: { title: "Rats" } };
    const story = { ...MINE, job: "story" as const };
    expect(turnOf({ conversation: ID, choice: story, form: { job: "story", shown } })).toEqual({ conversation: ID, job: "story", choice: story, form: shown });
    // the choice has not followed the form yet (the Settings were not read): the form's job is what is asked for
    expect(turnOf({ conversation: ID, choice: undefined, form: { job: "arc", shown } })).toEqual({ conversation: ID, job: "arc", form: shown });
    expect(turnOf({ conversation: ID, choice: MINE, form: { job: "story", shown } })).toEqual({ conversation: ID, job: "story", choice: story, form: shown });
  });

  it("is the page it comes from, with a form, with a suggestion and with neither (#481 step 2)", () => {
    const page = { route: "/stories", shows: [], tools: [] };
    const shown = { kind: "theme", fields: { title: "" } };
    expect(turnOf({ conversation: ID, choice: MINE, page })).toEqual({ conversation: ID, job: "chat", choice: MINE, page });
    expect(turnOf({ conversation: ID, choice: MINE, form: { job: "chat", shown }, page })).toMatchObject({ form: shown, page });
    expect(turnOf({ conversation: ID, choice: MINE, form: { job: "chat", shown }, own: { job: "suggest" }, page })).toEqual({ conversation: ID, job: "suggest", form: shown, page });
  });

  it("is a suggestion's own job with the model Settings has for it, never the conversation's", () => {
    const shown = { kind: "theme", fields: { title: "" } };
    expect(turnOf({ conversation: ID, choice: MINE, form: { job: "chat", shown }, own: { job: "suggest" } })).toEqual({ conversation: ID, job: "suggest", form: shown });
  });

  it("never names a form for a turn of a suggestion's job without one", () => {
    expect(turnOf({ conversation: ID, choice: MINE, own: { job: "suggest" } })).toEqual({ conversation: ID, job: "suggest" });
  });
});

describe("the model on a page with a form", () => {
  it("is the one the person chose when they are already making what the form holds", () => {
    expect(atForm(MINE, "chat", JOBS, PROVIDERS)).toBe(MINE);
  });

  it("follows the form's job to its model from Settings, as choosing it in the composer does", () => {
    expect(atForm(MINE, "story", JOBS, PROVIDERS)).toEqual({ job: "story", provider: "anthropic", model: "large-model", effort: "high", thinking: "default" });
    expect(atForm(MINE, "arc", JOBS, PROVIDERS)).toEqual({ job: "arc", provider: "openai", model: "other-model", effort: "default", thinking: "default" });
  });

  it("keeps the model and names the job where Settings holds none for it", () => {
    expect(atForm(MINE, "story", [], PROVIDERS)).toEqual({ ...MINE, job: "story" });
  });

  it("is still nothing when there is nothing to choose from", () => {
    expect(atForm(undefined, "story", [], PROVIDERS)).toBeUndefined();
    expect(atForm(undefined, "story", JOBS, PROVIDERS)?.model).toBe("large-model");
  });
});

describe("the composer's choice as a form comes and goes", () => {
  const ARC = atForm(MINE, "arc", JOBS, PROVIDERS);

  it("gives back what the person was making when the form that said otherwise has gone", () => {
    const on = formChoice(MINE, undefined, "arc", JOBS, PROVIDERS);
    expect(on).toEqual({ choice: ARC, before: MINE });
    expect(formChoice(on.choice, on.before, undefined, JOBS, PROVIDERS)).toEqual({ choice: MINE, before: undefined });
  });

  it("keeps that through one form after another", () => {
    const arc = formChoice(MINE, undefined, "arc", JOBS, PROVIDERS);
    const story = formChoice(arc.choice, arc.before, "story", JOBS, PROVIDERS);
    expect(story.choice?.job).toBe("story");
    expect(story.before).toBe(MINE);
    expect(formChoice(story.choice, story.before, undefined, JOBS, PROVIDERS).choice).toBe(MINE);
  });

  it("changes nothing on a form of what the person is already making, and keeps a model chosen there", () => {
    expect(formChoice(MINE, undefined, "chat", JOBS, PROVIDERS)).toEqual({ choice: MINE, before: undefined });
    const other = { ...MINE, model: "chosen-on-the-form" };
    expect(formChoice(other, undefined, undefined, JOBS, PROVIDERS)).toEqual({ choice: other, before: undefined });
  });
});

describe("the newest ask of a conversation", () => {
  it("is its last message of the person's", () => {
    expect(lastAsk([])).toBeUndefined();
    expect(lastAsk([{ id: "1", role: "user" }, { id: "2", role: "assistant" }])).toBe("1");
    expect(lastAsk([{ id: "1", role: "user" }, { id: "2", role: "assistant" }, { id: "3", role: "user" }, { id: "4", role: "assistant" }])).toBe("3");
    expect(lastAsk([{ id: "2", role: "assistant" }])).toBeUndefined();
  });
});

describe("the ask a suggestion's own tools belong to", () => {
  const suggest = { job: "suggest" as const };

  it("is the one they were asked with, for every request of it", () => {
    const line = askLine<typeof suggest>();
    line.will(suggest);
    // the first request of the ask, then the one after the page ran its tool
    expect(line.at("1")).toEqual({ fresh: true, own: suggest });
    expect(line.at("1")).toEqual({ fresh: false, own: suggest });
    expect(line.at("1")).toEqual({ fresh: false, own: suggest });
  });

  it("is not the next thing typed in the panel", () => {
    const line = askLine<typeof suggest>();
    line.will(suggest);
    line.at("1");
    expect(line.at("2")).toEqual({ fresh: true, own: undefined });
    expect(line.at("2")).toEqual({ fresh: false, own: undefined });
  });

  it("is not an ask made before, when the box asks as itself", () => {
    const line = askLine<typeof suggest>();
    line.will(suggest);
    line.will(undefined);
    expect(line.at("1")).toEqual({ fresh: true, own: undefined });
  });

  it("is no ask at all while a conversation that was opened has only been read", () => {
    const line = askLine<typeof suggest>();
    line.read("7");
    // something asks what the tools are before anyone asked anything
    expect(line.at("7")).toEqual({ fresh: false, own: undefined });
    expect(line.at("8")).toEqual({ fresh: true, own: undefined });
    line.will(suggest);
    line.read(undefined);
    // a new conversation was started before the suggestion was sent: it is not owed to whatever is asked next
    expect(line.at("1")).toEqual({ fresh: true, own: undefined });
  });
});
