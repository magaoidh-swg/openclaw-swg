// A character that answers by itself: what the model is asked, what is said, and what bounds it.
import { describe, expect, it } from "vitest";
import type { Content, Store, WorldChange } from "../../packages/core/store.ts";
import type { AgentEvent } from "./bridge.ts";
import { openStore } from "../../packages/core/store.ts";
import { aboutParts, createVoice, facts, knowsOf, spoken, VOICE_CEILING_TEXT, VOICE_FACT_MAX, VOICE_HOURLY_MAX, VOICE_KNOWS_MAX, voiceCeilings, unsaidWhy, type VoiceAsk } from "./voice.ts";

const CHANGE = "wv-abcd1234";
const START = Date.parse("2026-12-16T12:00:00Z");

function setup(opts: { spec?: Record<string, unknown>; cast?: Record<string, unknown>; arc?: boolean; state?: string; reply?: (ask: VoiceAsk) => Promise<string> | string } = {}) {
  let now = START;
  const kv = new Map<string, string>();
  const events: Array<{ kind?: string; raw: string }> = [];
  const asked: VoiceAsk[] = [];
  const saidInGame: Array<{ actor: string; text: string; player: string }> = [];
  let refused: string | undefined;
  const spec = { kind: "npc", cast: "vess-tarkin-k3f9", answers: true, planet: "naboo", x: -4895, z: 4106, ...opts.spec };
  const change = { id: CHANGE, key: CHANGE, kind: "npc", spec: JSON.stringify(spec), state: opts.state ?? "applied", objects: "[9001]", created: "", updated: "", ...(opts.arc ? { arc: "the-smuggler-war-x1y2", phase: 1 } : {}) } as WorldChange;
  const content: Record<string, Partial<Content>> = {
    "vess-tarkin-k3f9": { id: "vess-tarkin-k3f9", kind: "cast", title: "Vess Tarkin", summary: "A moisture farmer.", text: "Nervous. Talks fast.", data: JSON.stringify({ mobile: "noble", owes: "a smuggler", debt: 5000, ...opts.cast }) },
    "the-smuggler-war-x1y2": { id: "the-smuggler-war-x1y2", kind: "arc", title: "The Smuggler War", summary: "Someone pays raiders.", text: "", data: JSON.stringify({ phases: [{ title: "Rumours", text: "Talk of raids." }, { title: "The raids", text: "Camps ring Anchorhead." }] }) },
  };
  const store = {
    kvGet: async (key: string) => kv.get(key),
    kvSet: async (key: string, value: string) => void kv.set(key, value),
    getWorldChange: async (id: string) => (id === CHANGE ? change : undefined),
    getContent: async (id: string) => content[id] as Content | undefined,
    getArcRun: async () => ({ arc: "the-smuggler-war-x1y2", state: "running", phase: 1, phaseStarted: "", count: 0, started: "", updated: "" }),
    addEvents: async (rows: Array<{ kind?: string; raw: string }>) => void events.push(...rows),
  } as unknown as Store;
  const voice = createVoice({
    store: async () => store,
    now: () => now,
    ask: async (ask) => {
      asked.push(ask);
      return { line: await (opts.reply ?? (() => "Keep your voice down."))(ask), seconds: 1.5, model: "test model" };
    },
    say: async (actor, text, player) => {
      if (refused) return { ok: false, why: refused };
      saidInGame.push({ actor, text, player });
      return { ok: true };
    },
  });
  const heard = (text: string, who = "Kira", scene = CHANGE): AgentEvent => ({ ts: new Date(now).toISOString(), type: "scene", scene, actor: "9002", kind: "heard", who, text, raw: "{}" });
  return { voice, heard, asked, saidInGame, events, kv, later: (ms: number) => void (now += ms), refuse: (why: string | undefined) => void (refused = why) };
}

describe("a character that answers by itself", () => {
  it("asks with who it is, what is true now and what was said, and says the line to the one who spoke", async () => {
    const { voice, heard, asked, saidInGame, events } = setup({ arc: true });
    await voice.heard(heard("Who is paying the raiders?"));
    expect(asked[0]).toEqual({
      character: "Vess Tarkin",
      about: "A moisture farmer.\nNervous. Talks fast.\nowes: a smuggler\ndebt: 5000",
      knows: [],
      world: "The Smuggler War: Someone pays raiders.\nNow: The raids. Camps ring Anchorhead.",
      // no setting is approved, no arc has ended: the voice keeps to its own facts as before
      everyone: "",
      past: "",
      place: "on the planet naboo",
      player: "Kira",
      text: "Who is paying the raiders?",
      said: [],
    });
    expect(saidInGame).toEqual([{ actor: "9002", text: "Keep your voice down.", player: "Kira" }]);
    expect(events.map((e) => e.kind)).toEqual(["answered"]);
    expect(JSON.parse(events[0]?.raw ?? "{}")).toMatchObject({ scene: CHANGE, actor: "9002", who: "Kira", text: "Keep your voice down. (test model, 1.5 s)" });

    await voice.heard(heard("And where is he?", "Tobin"));
    expect(asked[1]?.said).toEqual([
      { who: "Kira", text: "Who is paying the raiders?" },
      { who: "Vess Tarkin", text: "Keep your voice down." },
    ]);
    expect((await voice.said(CHANGE)).map((l) => l.who)).toEqual(["Kira", "Vess Tarkin", "Tobin", "Vess Tarkin"]);
  });

  it("is given what it knows as a list of its own: a cast entry's facts, and the lines after the first of its own description", async () => {
    const { voice, heard, asked } = setup({ spec: { about: "Sits by the well since the raids.\n- The well went dry nine days ago.\n\nDravis has not been seen since." }, cast: { knows: ["Dravis lent you 5000 credits.", "  ", 7] } });
    await voice.heard(heard("Where is Dravis?"));
    expect(asked[0]).toMatchObject({
      // the facts are not repeated among who it is
      about: "A moisture farmer.\nNervous. Talks fast.\nowes: a smuggler\ndebt: 5000\nSits by the well since the raids.",
      knows: ["Dravis lent you 5000 credits.", "The well went dry nine days ago.", "Dravis has not been seen since."],
    });
  });

  it("reads facts as short lines, and not more of them than the Studio takes", () => {
    expect(knowsOf(JSON.stringify({ mobile: "noble", knows: [" a  fact ", "", "* another", 3] }))).toEqual(["a fact", "another"]);
    expect(knowsOf(JSON.stringify({ knows: "not a list" }))).toEqual([]);
    expect(knowsOf("not json")).toEqual([]);
    expect(aboutParts("Runs the landing pads. Hates paperwork.")).toEqual({ who: "Runs the landing pads. Hates paperwork.", knows: [] });
    expect(aboutParts(undefined)).toEqual({ who: "", knows: [] });
    expect(facts(Array.from({ length: 30 }, (_, i) => "x".repeat(400) + i))).toHaveLength(VOICE_KNOWS_MAX);
    expect(facts(["x".repeat(400)])[0]).toHaveLength(VOICE_FACT_MAX);
  });

  it("is given its own description when it is no cast entry", async () => {
    const { voice, heard, asked } = setup({ spec: { cast: undefined, mobile: "noble", name: "The harbour master", about: "Runs the landing pads. Hates paperwork." } });
    await voice.heard(heard("Hello."));
    expect(asked[0]).toMatchObject({ character: "The harbour master", about: "Runs the landing pads. Hates paperwork.", world: "" });
  });

  it("says nothing when the model does, when the model fails, or when the character is not in the game", async () => {
    const silent = setup({ reply: () => "" });
    await silent.voice.heard(silent.heard("Anyone seen my speeder?"));
    expect(silent.saidInGame).toEqual([]);
    expect(JSON.parse(silent.events[0]?.raw ?? "{}")).toMatchObject({ kind: "unanswered", text: "it took the words as not meant for it and said nothing" });

    const failing = setup({
      reply: () => {
        throw new Error("no key is set for Anthropic");
      },
    });
    await failing.voice.heard(failing.heard("Hello."));
    expect(failing.saidInGame).toEqual([]);
    expect(JSON.parse(failing.events[0]?.raw ?? "{}").text).toBe("no answer from the model: no key is set for Anthropic");

    const gone = setup({ state: "removed" });
    await gone.voice.heard(gone.heard("Hello."));
    expect(gone.asked).toEqual([]);
  });

  it("keeps a line the game would not say, with why, in the game log and the conversation, and never says it later (#446)", async () => {
    const { voice, heard, asked, saidInGame, events, refuse } = setup({ reply: (ask) => (ask.text === "What do traders ask for copper?" ? "Twelve a unit, last I looked." : "Welcome back.") });
    refuse("Kira is not online");
    await voice.heard(heard("What do traders ask for copper?"));
    expect(saidInGame).toEqual([]);
    expect(events.map((e) => e.kind)).toEqual(["unanswered"]);
    expect(JSON.parse(events[0]?.raw ?? "{}")).toMatchObject({ kind: "unanswered", who: "Kira", text: "not said: Kira is not online", line: "Twelve a unit, last I looked. (test model, 1.5 s)" });
    // the World page reads the conversation: the line is there, marked as not said, with why
    expect((await voice.said(CHANGE)).map((l) => ({ who: l.who, text: l.text, unsaid: l.unsaid }))).toEqual([
      { who: "Kira", text: "What do traders ask for copper?", unsaid: undefined },
      { who: "Vess Tarkin", text: "Twelve a unit, last I looked.", unsaid: "Kira is not online" },
    ]);

    // she is back and speaks again: the stale line is not said, and the model is not told it said it
    refuse(undefined);
    await voice.heard(heard("Hello again."));
    expect(saidInGame.map((s) => s.text)).toEqual(["Welcome back."]);
    expect(asked[1]?.said).toEqual([{ who: "Kira", text: "What do traders ask for copper?" }]);
  });

  it("words the game's refusals for a person", () => {
    expect(unsaidWhy("the bridge refused actor: target is not an online player", "Kira")).toBe("Kira is not online");
    expect(unsaidWhy("the bridge refused actor: no such object 9002", "Kira")).toBe("the game refused it: no such object 9002");
    expect(unsaidWhy("the bridge did not answer", "Kira")).toBe("the game refused it: the bridge did not answer");
  });

  it("ignores what is not a line said near one of its characters", async () => {
    const { voice, heard, asked } = setup();
    await voice.heard(heard("Hello.", "Kira", "w-abcd1234")); // one that only listens: an agent answers through it
    await voice.heard(heard("Hello.", "Kira", "st-ab12-0-1")); // a scene of a story
    await voice.heard({ ...heard("x"), kind: "near" });
    await voice.heard(heard("   "));
    expect(asked).toEqual([]);
  });

  it("answers one line at a time: of what is said meanwhile, the last is answered next and the model is given all of it", async () => {
    let release: (line: string) => void = () => undefined;
    const { voice, heard, asked, saidInGame } = setup({ reply: (ask) => (ask.text === "One." ? new Promise<string>((resolve) => (release = resolve)) : "To the last of you.") });
    const first = voice.heard(heard("One."));
    await new Promise((resolve) => setTimeout(resolve, 10));
    await voice.heard(heard("Two.", "Tobin"));
    await voice.heard(heard("Three.", "Mara"));
    expect(asked.length).toBe(1);
    release("To the first.");
    await first;
    expect(saidInGame.map((s) => `${s.player}: ${s.text}`)).toEqual(["Kira: To the first.", "Mara: To the last of you."]);
    expect(asked[1]?.said.map((l) => l.text)).toEqual(["One.", "Two.", "To the first."]);
  });

  it("stops at its hourly ceiling, says so once, and answers again when the hour is over", async () => {
    const { voice, heard, saidInGame, events, later } = setup();
    for (let i = 0; i < VOICE_HOURLY_MAX + 3; i++) {
      await voice.heard(heard(`Line ${i}.`));
      later(1000);
    }
    expect(saidInGame.length).toBe(VOICE_HOURLY_MAX);
    expect(events.filter((e) => e.kind === "unanswered").length).toBe(1);
    later(3_600_000);
    await voice.heard(heard("Still there?"));
    expect(saidInGame.length).toBe(VOICE_HOURLY_MAX + 1);
  });

  it("remembers a conversation over a restart of this server", async () => {
    const before = setup();
    await before.voice.heard(before.heard("Remember me."));
    const after = setup();
    for (const [key, value] of before.kv) after.kv.set(key, value);
    await after.voice.heard(after.heard("Do you?"));
    expect(after.asked[0]?.said.map((l) => l.text)).toEqual(["Remember me.", "Keep your voice down."]);
  });
});

describe("a spoken line", () => {
  it("is told the news of the planet it stands on, with what else is true now", async () => {
    const asked: VoiceAsk[] = [];
    const planets: Array<string | undefined> = [];
    const spec = { kind: "npc", mobile: "noble", name: "The fair warden", about: "Keeps the fair in order.", answers: true, planet: "naboo", x: -4895, z: 4106 };
    const change = { id: CHANGE, key: CHANGE, kind: "npc", spec: JSON.stringify(spec), state: "applied", objects: "[9001]", created: "", updated: "" } as WorldChange;
    const store = { kvGet: async () => undefined, kvSet: async () => undefined, getWorldChange: async () => change, addEvents: async () => undefined } as unknown as Store;
    const voice = createVoice({
      store: async () => store,
      now: () => START,
      ask: async (ask) => {
        asked.push(ask);
        return { line: "They say the raiders are beaten.", seconds: 1, model: "test model" };
      },
      news: async (planet) => {
        planets.push(planet);
        return "The raiders at the river mouth are beaten.\nThe harvest fair opens in Theed.";
      },
      say: async () => ({ ok: true }),
    });
    await voice.heard({ ts: "t", type: "scene", scene: CHANGE, actor: "9002", kind: "heard", who: "kira", text: "Any news?", raw: "{}" });
    expect(planets).toEqual(["naboo"]);
    expect(asked[0]?.world).toBe("The news here lately, which you have heard like anyone else:\nThe raiders at the river mouth are beaten.\nThe harvest fair opens in Theed.");
  });

  it("is one printable line the game takes", () => {
    expect(spoken("  Not here.\nLater,\tby the well.\u0007 ")).toBe("Not here. Later, by the well.");
    expect(spoken("x".repeat(900)).length).toBe(400);
  });
});

describe("the hourly ceiling, for the Now page's warning", () => {
  it("names the characters that reached it within the last hour, once each, and nobody else", async () => {
    const store = await openStore({});
    const at = (minutesAgo: number) => new Date(START - minutesAgo * 60_000).toISOString();
    const event = (ts: string, scene: string, kind: string, text: string) => ({ ts, type: "scene", player: "kira", scene, actor: "9001", kind, raw: JSON.stringify({ ts, type: "scene", scene, kind, who: "Kira", text }) });
    await store.addWorldChange({ id: "wv-aaaa1111", key: "wv-aaaa1111", kind: "npc", spec: JSON.stringify({ kind: "npc", name: "The fair warden", answers: true, planet: "naboo", x: 0, z: 0 }) }, at(300));
    await store.addEvents([
      // more than an hour ago: over
      event(at(200), "wv-aaaa1111", "unanswered", VOICE_CEILING_TEXT),
      // within the hour, twice for one character and once for a scene the store does not know
      event(at(40), "wv-aaaa1111", "unanswered", VOICE_CEILING_TEXT),
      event(at(30), "wv-bbbb2222", "unanswered", VOICE_CEILING_TEXT),
      // unanswered for another reason, and an answer: no warning
      event(at(20), "wv-cccc3333", "unanswered", "no answer from the model: timeout"),
      event(at(10), "wv-dddd4444", "answered", "Keep your voice down."),
    ]);
    expect(VOICE_CEILING_TEXT).toContain(`${VOICE_HOURLY_MAX} times this hour`);
    expect(await voiceCeilings(store, START)).toEqual([
      { scene: "wv-bbbb2222", ts: at(30) },
      { scene: "wv-aaaa1111", character: "The fair warden", ts: at(40) },
    ]);
    expect(await voiceCeilings(store, START + 3 * 3_600_000)).toEqual([]);
    await store.close();
  });
});

describe("a character knows the world it lives in (#335)", () => {
  const ISO = new Date(START).toISOString();
  const DAY = 86_400_000;

  /** A real store with an approved setting for everywhere and one for another planet, a theme, and arcs that ended. */
  async function world() {
    const store = await openStore({});
    const save = async (c: Omit<Content, "state" | "created" | "updated" | "version" | "author">, state: Content["state"] = "approved") => {
      await store.saveContent({ ...c, author: "person" } as Omit<Content, "state" | "created" | "updated" | "version">, "person", ISO);
      if (state !== "draft") await store.setContentState(c.id, state, "person", ISO);
    };
    await save({ id: "the-era-a1b2", kind: "setting", title: "The year after Yavin", summary: "The era.", text: "The Empire rules the galaxy. Lord Vader is its enforcer.", data: "{}" });
    await save({ id: "tatooine-life-c3d4", kind: "setting", title: "Life on Tatooine", summary: "Water.", text: "Water is worth more than credits.", data: "{}", scope: { planets: ["tatooine"] } });
    await save({ id: "fear-e5f6", kind: "theme", title: "Fear of the Empire", summary: "People whisper about patrols.", text: "Patrols double at night.", data: "{}" }, "active");
    await save({ id: "a-draft-g7h8", kind: "setting", title: "Unapproved", summary: "Not yet.", text: "The Hutts rule.", data: "{}" }, "draft");
    const arcData = (planet: string) => JSON.stringify({ phases: [{ title: "Raids", text: "Raids.", world: [{ kind: "npc", planet, x: 0, z: 0, mobile: "commoner" }] }], outcomes: [{ id: "held", label: "Theed held" }, { id: "fell", label: "Theed fell" }] });
    await save({ id: "the-raids-i9j0", kind: "arc", title: "The Raids", summary: "Secretly paid by the governor.", text: "x", data: arcData("naboo") });
    await save({ id: "the-dunes-k1l2", kind: "arc", title: "The Dunes", summary: "x", text: "x", data: arcData("tatooine") });
    for (const [arc, daysAgo] of [["the-raids-i9j0", 20], ["the-dunes-k1l2", 2]] as const) {
      await store.startArcRun(arc, ISO);
      await store.updateArcRun(arc, { state: "ended", ended: new Date(START - daysAgo * DAY).toISOString(), endCause: "last_phase", outcome: "held" }, ISO);
    }
    return store;
  }

  function voiceOn(store: Store, asked: VoiceAsk[], planets: Array<string | undefined>) {
    return createVoice({
      store: async () => store,
      now: () => START,
      ask: async (ask) => {
        asked.push(ask);
        return { line: "The Empire, as ever.", seconds: 1, model: "test model" };
      },
      news: async (planet) => {
        planets.push(planet);
        return planet === "naboo" ? "The harvest fair opens in Theed." : "";
      },
      say: async () => ({ ok: true }),
    });
  }

  it("a placed character is told what everyone knows on its planet, what happened there, and its news", async () => {
    const store = await world();
    await store.addWorldChange({ id: CHANGE, key: CHANGE, kind: "npc", spec: JSON.stringify({ kind: "npc", name: "The fair warden", about: "Keeps the fair in order.", answers: true, planet: "naboo", x: 0, z: 0 }) }, ISO);
    await store.updateWorldChange(CHANGE, { state: "applied", objects: "[9001]" }, ISO);
    const asked: VoiceAsk[] = [];
    const planets: Array<string | undefined> = [];
    await voiceOn(store, asked, planets).heard({ ts: "t", type: "scene", scene: CHANGE, actor: "9002", kind: "heard", who: "kira", text: "Who rules the galaxy?", raw: "{}" });
    // the setting for everywhere and the theme; not tatooine's setting, not a draft
    expect(asked[0]?.everyone).toBe("The year after Yavin: The Empire rules the galaxy. Lord Vader is its enforcer.\nFear of the Empire: Patrols double at night.");
    // the arc that ended on naboo, by the sentence it ended on; not the one on tatooine, and nothing of its summary
    expect(asked[0]?.past).toBe("The Raids ended: Theed held. 20 days ago.");
    expect(asked[0]?.world).toBe("The news here lately, which you have heard like anyone else:\nThe harvest fair opens in Theed.");
    expect(planets).toEqual(["naboo"]);

    // a person sets it to remember none
    await store.kvSet("voice:past", JSON.stringify({ count: 0, days: 90 }));
    await voiceOn(store, asked, planets).heard({ ts: "t", type: "scene", scene: CHANGE, actor: "9002", kind: "heard", who: "kira", text: "And the raids?", raw: "{}" });
    expect(asked[1]?.past).toBe("");
    await store.close();
  });

  it("a story scene's character is told the same for the planet the scene is on, where before it was told nothing of the world", async () => {
    const store = await world();
    const asked: VoiceAsk[] = [];
    const planets: Array<string | undefined> = [];
    const scene = "sv-ab12-0-1";
    await voiceOn(store, asked, planets).heardAs({ ts: "t", type: "scene", scene, actor: "9003", kind: "heard", who: "kira", text: "Any news?", raw: "{}" }, { character: "Old Rell", about: "A character in the story.", world: "", place: "the cantina, on the planet tatooine", planet: "tatooine" });
    expect(asked[0]).toMatchObject({
      character: "Old Rell",
      everyone: "The year after Yavin: The Empire rules the galaxy. Lord Vader is its enforcer.\nLife on Tatooine: Water is worth more than credits.\nFear of the Empire: Patrols double at night.",
      past: "The Dunes ended: Theed held. 2 days ago.",
      // no news on tatooine: the block is left out
      world: "",
    });
    expect(planets).toEqual(["tatooine"]);
    await store.close();
  });

  it("a rehearsed scene's character answers as in a run, its lines marked as rehearsal, not kept, and not counted (#334)", async () => {
    const store = await world();
    const asked: VoiceAsk[] = [];
    const scene = "sv-cd34-1-1";
    const voice = voiceOn(store, asked, []);
    const part = { character: "Old Rell", about: "A character in the story.", world: "", place: "the cantina, on the planet tatooine", planet: "tatooine", rehearsal: true };
    const before = (await store.counts("2000-01-01T00:00:00.000Z")).events;
    await voice.heardAs({ ts: "t", type: "scene", scene, actor: "9003", kind: "heard", who: "kira", text: "Any news?", raw: "{}" }, part);
    await voice.heardAs({ ts: "t", type: "scene", scene, actor: "9003", kind: "heard", who: "kira", text: "And the raids?", raw: "{}" }, part);
    // it answered both, and the second was given the first line of the rehearsal's conversation
    expect(asked).toHaveLength(2);
    expect(asked[1]?.said.map((s) => s.text)).toEqual(["Any news?", "The Empire, as ever."]);
    // in the game log, marked: kind rehearsal, with what it would have been
    const lines = (await store.events({ type: "scene" })).filter((e) => e.scene === scene);
    expect(lines.map((e) => e.kind)).toEqual(["rehearsal", "rehearsal"]);
    expect(JSON.parse(lines[0]?.raw ?? "{}")).toMatchObject({ kind: "rehearsal", rehearsal: "answered" });
    // not kept: no conversation is saved for the character, and the day's count of the game log is as it was
    expect(await store.kvGet(`voice:${scene}`)).toBeUndefined();
    expect((await store.counts("2000-01-01T00:00:00.000Z")).events).toBe(before);
    // a run's character, as before: saved and counted
    await voice.heardAs({ ts: "t", type: "scene", scene: "sv-cd34-1-2", actor: "9004", kind: "heard", who: "kira", text: "Any news?", raw: "{}" }, { ...part, rehearsal: undefined });
    expect(await store.kvGet("voice:sv-cd34-1-2")).toBeDefined();
    expect((await store.counts("2000-01-01T00:00:00.000Z")).events).toBe(before + 1);
    await store.close();
  });
});

describe("a spoken line and the resource report (issue #171)", () => {
  it("is told the report's lines for the planet it stands on, with what the player asked about", async () => {
    const asked: VoiceAsk[] = [];
    const calls: Array<[string, string]> = [];
    const spec = { kind: "npc", mobile: "noble", name: "The commodities clerk", about: "Reads the bazaar terminals all day.", answers: true, planet: "naboo", x: -4895, z: 4106 };
    const change = { id: CHANGE, key: CHANGE, kind: "npc", spec: JSON.stringify(spec), state: "applied", objects: "[9001]", created: "", updated: "" } as WorldChange;
    const store = { kvGet: async () => undefined, kvSet: async () => undefined, getWorldChange: async () => change, addEvents: async () => undefined } as unknown as Store;
    const voice = createVoice({
      store: async () => store,
      now: () => START,
      ask: async (ask) => {
        asked.push(ask);
        return { line: "Vendu? From four credits a unit, last I looked.", seconds: 1, model: "test model" };
      },
      resources: async (planet, text) => {
        calls.push([planet, text]);
        return ["What the surveyors and the bazaar say on naboo (as of 2026-12-23 12:15 UTC; asking prices across the galaxy, nobody's sales):", "- Vendu, a Nabooian Fiberplast: about 5 days left; on offer from 4 to 6 credits a unit (4 lots, middle price 4.50)."];
      },
      say: async () => ({ ok: true }),
    });
    await voice.heard({ ts: "t", type: "scene", scene: CHANGE, actor: "9002", kind: "heard", who: "kira", text: "What is Vendu going for?", raw: "{}" });
    expect(calls).toEqual([["naboo", "What is Vendu going for?"]]);
    expect(asked[0]?.world).toContain("- Vendu, a Nabooian Fiberplast: about 5 days left; on offer from 4 to 6 credits a unit");
  });
});
