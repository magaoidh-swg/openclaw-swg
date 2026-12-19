// The form tools (apps/web/src/lib/form-tools.ts, #433): what the Writer may set in an open form, and that a value
// it sets is held to the rules of a typed one and to what the service refuses on save.
import { describe, expect, it } from "vitest";
import { applied, fieldNames, fieldWords, FORM_STEPS, newProblems, problemWords, refusedAnswer, refusedLine, setAnswer, setFields, setFieldsTool, setLine, standIn, type FormCheck } from "../../apps/web/src/lib/form-tools.ts";
import { asked, EMPTY_DRAFT, entryOf, started, toLocal, typed, undoneTurn, written, type LoreDraft } from "../../apps/web/src/lib/form-state.ts";
import { formProblems } from "../../apps/web/src/lib/lore-form.ts";
import { arcFields, commonFields, otherFields, placingFields, themeFields } from "../core/content-form.ts";
import { checkContent } from "../core/content.ts";

// a setting: the kind with no dates and no details of its own (a theme has its time since #486)
const draft = (more: Partial<LoreDraft> = {}): LoreDraft => ({ ...EMPTY_DRAFT, kind: "setting", summary: "Spice is scarce.", ...more });

describe("set_fields", () => {
  it("is described by the service's own description of an entry's fields, for the kind of entry the form holds", () => {
    const placing = placingFields() as Record<string, unknown>;
    const other = otherFields() as Record<string, unknown>;
    const pick = (from: Record<string, unknown>, ...names: string[]) => Object.fromEntries(names.map((name) => [name, from[name]]));
    const setting = setFieldsTool("setting");
    expect(setting.name).toBe("set_fields");
    expect(setting.parameters.properties).toEqual({ ...commonFields(), planets: placing.planets });
    expect(setting.parameters.additionalProperties).toBe(false);
    expect(setting.description).toContain("Saves nothing");
    const theme = setFieldsTool("theme");
    expect(theme.parameters.additionalProperties).toBe(false);
    // who it is for (#496): a theme, an event and an arc take sides and levels; no other kind does.
    // A theme's dates, the words of its time and its headlines, as the service describes a theme's (#486)
    expect(theme.parameters.properties).toEqual({ ...commonFields(), ...pick(placing, "planets", "sides", "levels", "starts", "ends"), ...(themeFields() as Record<string, unknown>) });
    expect(Object.keys(theme.parameters.properties as object)).toEqual(["title", "summary", "text", "planets", "sides", "levels", "starts", "ends", "schedule", "headlines"]);
    expect(theme.description).toContain("A theme's schedule and its headlines are each replaced whole");
    // each kind: the fields every entry has, where it applies, its dates, and the details of its kind
    expect(setFieldsTool("place").parameters.properties).toEqual({ ...commonFields(), ...pick(other, "planet", "x", "z") });
    expect(setFieldsTool("cast").parameters.properties).toEqual({ ...commonFields(), planets: placing.planets, ...pick(other, "mobile", "mood", "knows") });
    // an event's one word of when beside its dates: the schedule's repeat, as the service describes it, with "" to take it out
    const repeat = { ...((arcFields() as { schedule: { properties: { repeat: Record<string, unknown> } } }).schedule.properties.repeat), enum: ["yearly", ""] };
    expect(setFieldsTool("event").parameters.properties).toEqual({ ...commonFields(), ...placing, repeat, ...pick(other, "holiday", "attendance") });
    expect(Object.keys(setFieldsTool("event").parameters.properties as object)).toEqual(["title", "summary", "text", "planets", "sides", "levels", "starts", "ends", "repeat", "holiday", "attendance"]);
    expect(fieldNames("arc")).not.toContain("repeat");
    // an arc's line of who it is for, kept from before sides and levels, is offered by no form (#496)
    expect(setFieldsTool("arc").parameters.properties).toEqual({ ...commonFields(), ...placing });
    expect(fieldNames("arc")).not.toContain("audience");
    expect(setFieldsTool("story").parameters.properties).toEqual(commonFields());
    expect(fieldNames("story")).toEqual(["title", "summary", "text"]);
    expect(FORM_STEPS).toBeGreaterThan(2);
  });

  it("gives the Writer this server's planets to choose from, when the game listed them", () => {
    const lists = { planets: ["naboo", "tatooine"] };
    const cast = setFieldsTool("cast", lists).parameters.properties as Record<string, { items?: unknown; maxItems?: number }>;
    expect(cast.planets?.items).toEqual({ type: "string", enum: ["naboo", "tatooine"] });
    expect(cast.planets?.maxItems).toBe((placingFields() as { planets: { maxItems: number } }).planets.maxItems);
    expect((setFieldsTool("place", lists).parameters.properties as Record<string, { enum?: unknown }>).planet?.enum).toEqual(["naboo", "tatooine"]);
    // a planet the game does not have is refused before the service is asked
    expect(setFields(draft({ kind: "cast" }), { planets: ["hoth"] }, lists)).toEqual({ ok: false, problems: ["planets: this game has no planet hoth. It has: naboo, tatooine."] });
    expect(setFields(draft({ kind: "place" }), { planet: "hoth" }, lists)).toMatchObject({ ok: false });
    expect(setFields(draft({ kind: "place" }), { planet: "hoth" })).toMatchObject({ ok: true });
  });

  it("sets where an entry applies, and [] is everywhere", () => {
    const on = setFields(draft(), { planets: ["Tatooine", "rori", "tatooine"] });
    expect(on).toMatchObject({ ok: true, set: ["planets"], draft: { where: { on: true, planets: ["tatooine", "rori"] } } });
    if (!on.ok) throw new Error("refused");
    expect(entryOf(on.draft).scope).toEqual({ planets: ["rori", "tatooine"] });
    expect(setFields(on.draft, { planets: [] })).toMatchObject({ ok: true, draft: { where: { on: false, planets: [] } } });
    // a place and a story have their planets in their own fields
    expect(setFields(draft({ kind: "place" }), { planets: ["tatooine"] })).toMatchObject({ ok: false });
    expect(setFields(draft(), { planets: "tatooine" })).toEqual({ ok: false, problems: ["planets: give it as a list of texts."] });
    expect(setFields(draft(), { planets: Array.from({ length: 13 }, (_, i) => `planet${i}`) })).toEqual({ ok: false, problems: ["planets: up to 12 of them."] });
  });

  it("sets an event's dates as the date fields hold them, and its holiday", () => {
    const event = draft({ kind: "event" });
    const set = setFields(event, { starts: "2026-12-19T18:00:00Z", ends: "2026-12-26T18:00:00Z", holiday: "lifeday" });
    if (!set.ok) throw new Error(set.problems.join(" "));
    expect(set.set).toEqual(["starts", "ends", "holiday"]);
    expect(set.draft.starts).toBe(toLocal("2026-12-19T18:00:00.000Z"));
    expect(entryOf(set.draft)).toMatchObject({ starts: "2026-12-19T18:00:00.000Z", ends: "2026-12-26T18:00:00.000Z", data: { holiday: "lifeday" } });
    // an empty text takes a date out; what is not a date is refused
    expect(setFields(set.draft, { ends: "", holiday: "" })).toMatchObject({ ok: true, draft: { ends: "", data: "" } });
    // a holiday is stopped on its end: taking only the end out is refused, as the form says of the field
    expect(setFields(set.draft, { ends: "" })).toEqual({ ok: false, problems: ["ends: Needed: the holiday is stopped then."] });
    expect(setFields(event, { starts: "next friday" })).toEqual({ ok: false, problems: ["starts: a date and time such as 2026-12-19T18:00:00Z."] });
    expect(setFields(event, { starts: "2026-12-19T18:00:00Z", ends: "2026-12-18T18:00:00Z" })).toEqual({ ok: false, problems: ["ends: Ends is before starts."] });
    // every year: kept as the schedule's one word, read back under the name it was set by, and taken out by an empty text
    const yearly = setFields(set.draft, { repeat: "yearly" });
    if (!yearly.ok) throw new Error(yearly.problems.join(" "));
    expect(entryOf(yearly.draft)).toMatchObject({ data: { holiday: "lifeday", schedule: { repeat: "yearly" } } });
    expect(() => checkContent({ ...entryOf(yearly.draft), title: "T", summary: "S", text: "X" }, "an-event")).not.toThrow();
    expect(setAnswer(yearly.draft, yearly.set, undefined)).toContain("- repeat: yearly");
    expect(setAnswer(yearly.draft, yearly.set, undefined)).not.toContain("- schedule:");
    expect(entryOf((setFields(yearly.draft, { repeat: "" }) as { draft: typeof event }).draft).data).toEqual({ holiday: "lifeday" });
    expect(setFields(event, { repeat: "monthly" })).toEqual({ ok: false, problems: ['repeat: "yearly", or an empty text for an event that runs once.'] });
    // what comes back is the time from starts to ends: without an end, or a year long, it is refused as the form says
    expect(setFields(draft({ kind: "event", starts: "2026-12-19T18:00" }), { repeat: "yearly" })).toEqual({ ok: false, problems: ["repeat: Needs an end: the time from starts to ends is what comes back each year."] });
    expect(setFields(yearly.draft, { ends: "2027-12-19T18:00:00Z" })).toMatchObject({ ok: true });
    expect(setFields(yearly.draft, { ends: "2027-12-19T18:00:00Z", repeat: "yearly" })).toEqual({ ok: false, problems: ["repeat: From starts to ends must be less than a year: next year's would begin before this one ended."] });
    // a setting has no dates
    expect(setFields(draft(), { starts: "2026-12-19T18:00:00Z" })).toMatchObject({ ok: false });
  });

  it("sets the details of a place, a character and an event through the form's own rules", () => {
    const place = setFields(draft({ kind: "place" }), { planet: "tatooine", x: 3900, z: -4600 });
    expect(place).toMatchObject({ ok: true, set: ["planet", "x", "z"] });
    if (!place.ok) throw new Error("refused");
    expect(entryOf(place.draft).data).toEqual({ planet: "tatooine", x: 3900, z: -4600 });
    expect(setFields(draft({ kind: "place" }), { x: 9000 })).toEqual({ ok: false, problems: ["x: Off the map: from -8000 to 8000."] });
    expect(setFields(draft({ kind: "place" }), { x: "3900" })).toEqual({ ok: false, problems: ["x: give it as a number."] });

    const cast = setFields(draft({ kind: "cast", data: JSON.stringify({ faction: "hutt" }) }), { mobile: "noble", mood: "npc_sitting_chair", knows: ["The well went dry nine days ago.", "  "] });
    if (!cast.ok) throw new Error("refused");
    // what the entry held besides is kept, and an empty row is not
    expect(entryOf(cast.draft).data).toEqual({ faction: "hutt", mobile: "noble", mood: "npc_sitting_chair", knows: ["The well went dry nine days ago."] });
    expect(setFields(cast.draft, { mood: "" })).toMatchObject({ ok: true });
    expect(entryOf((setFields(cast.draft, { mood: "" }) as { draft: LoreDraft }).draft).data).not.toHaveProperty("mood");
    expect(setFields(draft({ kind: "cast" }), { mobile: "A Noble" })).toEqual({ ok: false, problems: ["mobile: The game's name for it: lower-case letters, digits and _."] });
    expect(setFields(draft({ kind: "cast" }), { knows: Array.from({ length: 21 }, () => "A fact.") })).toEqual({ ok: false, problems: ["knows: Up to 20 facts."] });
    expect(setFields(draft({ kind: "cast" }), { knows: ["x".repeat(301)] })).toMatchObject({ ok: false });

    const herald = { planet: "naboo", x: -4900, z: 4100, mobile: "commoner" };
    const event = setFields(draft({ kind: "event" }), { attendance: { herald, reward: { kind: "badge", name: "bdg_fair" } } });
    expect(event).toMatchObject({ ok: true, set: ["attendance"] });
    expect(setFields(draft({ kind: "event" }), { attendance: { herald: { ...herald, x: 9000 }, reward: { kind: "badge", name: "bdg_fair" } } })).toEqual({ ok: false, problems: ["attendance: Off the map: from -8000 to 8000."] });
    expect(setFields(draft({ kind: "event" }), { attendance: "yes" })).toEqual({ ok: false, problems: ["attendance: give it as an object with its fields."] });

    expect(setFields(draft({ kind: "arc" }), { audience: "Rebel characters on Tatooine" })).toMatchObject({ ok: false, problems: [expect.stringMatching(/^audience: not a field of this form/)] });
  });

  it("sets who it is for: the sides and levels the service takes, or why not (#496)", () => {
    const set = setFields(draft({ kind: "arc", where: { on: true, planets: ["tatooine"] } }), { sides: ["Imperial", "rebel"], levels: { min: 20 } });
    expect(set).toMatchObject({ ok: true, set: ["sides", "levels"] });
    // the planets are kept, the sides in the service's order
    if (set.ok) expect(set.draft.where).toEqual({ on: true, planets: ["tatooine"], sides: ["rebel", "imperial"], levels: { min: 20 } });
    if (set.ok) expect(entryOf(set.draft).scope).toEqual({ planets: ["tatooine"], sides: ["rebel", "imperial"], levels: { min: 20 } });
    // [] and {} are everyone
    const cleared = setFields(draft({ kind: "theme", where: { on: false, planets: [], sides: ["rebel"], levels: { max: 10 } } }), { sides: [], levels: {} });
    if (cleared.ok) expect(entryOf(cleared.draft).scope).toBeNull();
    expect(setFields(draft({ kind: "theme" }), { sides: ["hutt"] })).toEqual({ ok: false, problems: ["sides: hutt is not a side. The sides: rebel, imperial, neutral; [] for every side."] });
    expect(setFields(draft({ kind: "theme" }), { levels: { min: 0 } })).toMatchObject({ ok: false, problems: [expect.stringMatching(/^levels: \{"min": 20, "max": 40\}, each a whole number from 1 to 90/)] });
    expect(setFields(draft({ kind: "theme" }), { levels: { min: 40, max: 20 } })).toEqual({ ok: false, problems: ["levels: The lowest level (40) is above the highest (20)."] });
    // a kind that is for nobody in particular has neither
    expect(setFields(draft({ kind: "cast" }), { sides: ["rebel"] })).toMatchObject({ ok: false, problems: [expect.stringMatching(/^sides: not a field of this form/)] });
  });

  it("sets the fields given and leaves the others, without changing the form it was given", () => {
    const before = draft();
    const outcome = setFields(before, { title: "The Spice Shortage", text: "A convoy was lost." });
    expect(outcome).toEqual({ ok: true, set: ["title", "text"], draft: draft({ title: "The Spice Shortage", text: "A convoy was lost." }) });
    expect(before.title).toBe("");
    // a field the person has not filled in yet is theirs to finish: it does not refuse what was set
    expect(setFields(draft(), { title: "The Spice Shortage" })).toMatchObject({ ok: true, set: ["title"] });
    expect(formProblems(draft({ title: "The Spice Shortage" })).map((p) => p.field)).toEqual(["text"]);
  });

  it("refuses the whole call when one value breaks a rule of the form", () => {
    const outcome = setFields(draft(), { title: "x".repeat(83), text: "A convoy was lost." });
    expect(outcome).toEqual({ ok: false, problems: ["title: 3 over the 80 characters a title may have."] });
    expect(setFields(draft(), { summary: "  " })).toEqual({ ok: false, problems: ["summary: Summary is required."] });
    expect(setFields(draft(), { title: "Two\nlines" })).toEqual({ ok: false, problems: ["title: A title is one line: take the line break out."] });
    expect(setFields(draft(), { text: "y".repeat(8001) })).toMatchObject({ ok: false });
  });

  it("refuses what is not one of its fields, and what is not text", () => {
    // a theme's form (#496, #486): who and where, and its time
    expect(setFields(draft({ kind: "theme" }), { kind: "arc" })).toEqual({ ok: false, problems: ["kind: not a field of this form. It has: title, summary, text, planets, sides, levels, starts, ends, schedule, headlines."] });
    expect(setFields(draft(), { data: "{}", title: "Fine" })).toMatchObject({ ok: false });
    expect(setFields(draft(), { title: 7 })).toEqual({ ok: false, problems: ["title: give it as text."] });
    expect(setFields(draft({ kind: "theme" }), {})).toEqual({ ok: false, problems: ["Nothing to set: give at least one of title, summary, text, planets, sides, levels, starts, ends, schedule, headlines."] });
    for (const wrong of [null, undefined, "title", ["title"], 3]) expect(setFields(draft(), wrong)).toMatchObject({ ok: false });
  });

  it("takes nothing the service would refuse for those fields, and refuses nothing the service would take", () => {
    const whole = { kind: "theme", title: "The Spice Shortage", summary: "Spice is scarce.", text: "A convoy was lost." };
    const saves = (more: Record<string, string>) => {
      try {
        checkContent({ ...whole, ...more }, "the-entry-0001");
        return true;
      } catch {
        return false;
      }
    };
    const filled = draft({ title: whole.title, text: whole.text });
    const tried: Array<Record<string, string>> = [
      { title: "x".repeat(80) },
      { title: "x".repeat(81) },
      { summary: "y".repeat(300) },
      { summary: "y".repeat(301) },
      { text: "z".repeat(8000) },
      { text: "z".repeat(8001) },
      { title: " " },
      { text: "" },
      { title: "a\nb" },
      { summary: "a\r\nb" },
      { text: "two\nlines are fine in a text" },
      { title: "  padded  " },
    ];
    for (const args of tried) expect([JSON.stringify(args).slice(0, 40), setFields(filled, args).ok]).toEqual([JSON.stringify(args).slice(0, 40), saves(args)]);
  });

  it("answers the Writer with the form read back and what the service's check said", () => {
    const set = setFields(draft({ kind: "theme" }), { title: "The Spice Shortage" });
    if (!set.ok) throw new Error("refused");
    const taken = setAnswer(set.draft, set.set, { ok: true, problems: [], unconfirmed: [{ kind: "creature", name: "womp_rat", why: "this server has no game to ask" }] });
    expect(taken.split("\n")).toEqual([
      "Set in the form: title. Nothing was saved: the person saves.",
      "THE FORM NOW",
      "- title: The Spice Shortage",
      "- summary: Spice is scarce.",
      "- text: (empty)",
      "- planets: (everywhere)",
      "- sides: (every side)",
      "- levels: (every level)",
      "- starts: (none)",
      "- ends: (none)",
      "The service's check of the whole form: it would take this form as it is.",
      "Names of the game the service could not confirm:",
      "- creature womp_rat: this server has no game to ask",
    ]);
    const refused = setAnswer(set.draft, set.set, { ok: false, problems: ["text: 1 to 8000 characters"], unconfirmed: [] });
    expect(refused).toContain("a save now would be refused");
    expect(refused).toContain("- text: 1 to 8000 characters");
    expect(setAnswer(set.draft, set.set, undefined)).toContain("could not be asked");
    // a long text is not sent back whole
    expect(setAnswer(draft({ text: "z".repeat(5000) }), ["text"], undefined).length).toBeLessThan(1200);
    expect(refusedAnswer(["title: 3 over the 80 characters a title may have."])).toBe("Refused, nothing was set in the form. title: 3 over the 80 characters a title may have. Fix it and set it again.");
  });

  it("tells the person in words what was set and what was refused", () => {
    expect(fieldWords(["title"])).toBe("the title");
    expect(fieldWords(["title", "summary", "text"])).toBe("the title, the summary and the text");
    expect(setLine(["title", "text"])).toBe("Set the title and the text.");
    expect(setLine(["planets", "sides", "levels", "starts", "mobile", "knows", "attendance"])).toBe("Set where it applies, the sides it is for, the levels it is for, the start, what it appears as, what it knows and who is counted and paid.");
    expect(refusedLine(["title: 3 over the 80 characters a title may have.", "kind: not a field of this form. It has: title, summary, text."])).toBe("Refused: Title: 3 over the 80 characters a title may have. kind: not a field of this form. It has: title, summary, text.");
    // what the service's check refused is said as the service says it, ended as a sentence where it has no end
    expect(refusedLine(['the game has no creature "krayt_dragn" (close: krayt_dragon)'])).toBe('Refused: the game has no creature "krayt_dragn" (close: krayt_dragon).');
    expect(refusedAnswer(["lower the reward", "pick another place."])).toBe("Refused, nothing was set in the form. lower the reward. pick another place. Fix it and set it again.");
    // never the arguments of the call
    for (const line of [setLine(["title"]), refusedLine(["title: x"])]) expect(line).not.toMatch(/[{}[\]]/);
  });

  it("says what went wrong with a turn in a sentence, never as JSON", () => {
    expect(problemWords(new Error('Status 409: {"detail":"The turn that was filling this form has ended."}'))).toBe("The turn that was filling this form has ended.");
    expect(problemWords(new Error('Status 404: {"detail":"no such conversation"}'))).toBe("No such conversation");
    expect(problemWords(new Error('Status 422: {"detail":[{"loc":["body"],"msg":"x"}]}'))).toBe("The Studio service did not take the request (422). Try again; if it stays, look at the Writers' room.");
    expect(problemWords(new Error("Status 502: <html>bad gateway</html>"))).toContain("(502)");
    expect(problemWords(new Error("Failed to fetch"))).toBe("Failed to fetch");
    expect(problemWords("plain")).toBe("plain");
  });

  it("goes one request back: the fields the Writer set as they were, the rest as the person left it", () => {
    let state = asked(started(draft({ title: "Mine" })));
    const first = setFields(state.draft, { title: "The Writer's" });
    if (!first.ok) throw new Error("refused");
    state = written(state, first.draft, setLine(first.set));
    // a second call of the same request: the earliest value is the one that comes back
    const second = setFields(state.draft, { title: "The Writer's second", text: "Its text." });
    if (!second.ok) throw new Error("refused");
    state = written(state, second.draft, setLine(second.set));
    // the person changed the summary meanwhile: taking the request back keeps it
    state = typed(state, { summary: "Edited by hand." });
    expect(state.draft).toEqual(draft({ title: "The Writer's second", summary: "Edited by hand.", text: "Its text." }));
    expect(undoneTurn(state).draft).toEqual(draft({ title: "Mine", summary: "Edited by hand." }));
  });
});

describe("one call of a form tool, with the service's check that saves nothing", () => {
  const taken: FormCheck = { ok: true, problems: [], unconfirmed: [] };
  const refusing = (...problems: string[]): FormCheck => ({ ok: false, problems, unconfirmed: [] });

  it("sets the form when the check takes the form that would result", async () => {
    let form = draft({ title: "Mine" });
    const asked: LoreDraft[] = [];
    const done = await applied({
      now: () => form,
      build: (d) => setFields(d, { title: "The Spice Shortage" }),
      check: async (d) => {
        asked.push(d);
        return taken;
      },
    });
    expect(done).toMatchObject({ ok: true, set: ["title"], draft: { title: "The Spice Shortage" }, check: taken });
    // the check was asked about the form that would result, and the form itself was not touched
    expect(asked.map((d) => d.title)).toEqual(["The Spice Shortage"]);
    expect(form.title).toBe("Mine");
    form = draft();
  });

  it("refuses a call for what it made wrong, and leaves the form as it was", async () => {
    const form = draft({ kind: "cast", title: "Vess", text: "A broker." });
    const done = await applied({
      now: () => form,
      build: (d) => setFields(d, { mobile: "krayt_dragn" }),
      check: async (d) => (detailsHave(d, "mobile") ? refusing('the game has no creature "krayt_dragn" (close: krayt_dragon)') : taken),
    });
    expect(done).toEqual({ ok: false, problems: ['the game has no creature "krayt_dragn" (close: krayt_dragon)'] });
  });

  it("does not refuse a call for what was wrong with the form before it, and reports it", async () => {
    const form = draft({ kind: "arc" });
    const lacks = "an arc needs phases";
    const done = await applied({ now: () => form, build: (d) => setFields(d, { title: "The raids" }), check: async () => refusing(lacks) });
    expect(done).toMatchObject({ ok: true, set: ["title"], check: { ok: false, problems: [lacks] } });
    if (!done.ok) throw new Error("refused");
    expect(setAnswer(done.draft, done.set, done.check)).toContain(`- ${lacks}`);
    // one problem was there before, one is the call's: refused for the call's
    const both = await applied({ now: () => form, build: (d) => setFields(d, { title: "The raids" }), check: async (d) => (d.title ? refusing(lacks, "title: taken by another arc") : refusing(lacks)) });
    expect(both).toEqual({ ok: false, problems: ["title: taken by another arc"] });
  });

  it("keeps what the person typed while the check was answering", async () => {
    let form = draft();
    const done = await applied({
      now: () => form,
      build: (d) => setFields(d, { title: "The Spice Shortage" }),
      check: async () => {
        form = { ...form, text: "Typed meanwhile." };
        return taken;
      },
    });
    expect(done).toMatchObject({ ok: true, draft: { title: "The Spice Shortage", text: "Typed meanwhile." } });
  });

  it("refuses by the form's rules before the service is asked, and sets the form when the service cannot be asked", async () => {
    let calls = 0;
    const count = async () => {
      calls += 1;
      return taken;
    };
    expect(await applied({ now: () => draft(), build: (d) => setFields(d, { title: "x".repeat(83) }), check: count })).toMatchObject({ ok: false });
    expect(calls).toBe(0);
    const down = await applied({ now: () => draft(), build: (d) => setFields(d, { title: "Fine" }), check: () => Promise.reject(new Error("Failed to fetch")) });
    expect(down).toMatchObject({ ok: true, check: undefined });
    // an arc whose details cannot be read cannot be sent: the same
    const unread = await applied({ now: () => draft({ kind: "arc", data: "{" }), build: (d) => setFields(d, { title: "Fine" }), check: async (d) => (entryOf(d), taken) });
    expect(unread).toMatchObject({ ok: true, check: undefined });
  });

  it("asks the check with a stand-in for a title, a summary or a text nobody wrote yet", () => {
    expect(standIn({ title: "", summary: " ", text: "A convoy was lost.", kind: "theme" })).toEqual({ title: "-", summary: "-", text: "A convoy was lost.", kind: "theme" });
    // so the check goes past them: it stops at the first thing wrong with an entry's shape
    expect(() => checkContent({ kind: "event", ...standIn({ title: "", summary: "", text: "" }) }, "the-entry-0001")).toThrow(/start/);
    expect(() => checkContent({ kind: "event", title: "", summary: "", text: "" }, "the-entry-0001")).toThrow(/title/);
    expect(newProblems(undefined, refusing("a"))).toEqual(["a"]);
    expect(newProblems(taken, refusing("a"))).toEqual(["a"]);
    expect(newProblems(refusing("a"), refusing("a", "b"))).toEqual(["b"]);
    expect(newProblems(refusing("a"), taken)).toEqual([]);
  });
});

const detailsHave = (d: LoreDraft, key: string): boolean => d.data.includes(`"${key}"`);
