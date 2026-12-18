// What the Lore form says is wrong while a person types (apps/web/src/lib/lore-form.ts, #430). The service decides
// on save: what the form asks for is never more than `checkContent` asks, and its limits are the service's.
import { describe, expect, it } from "vitest";
import { formProblems, LIMITS, problemOf, repeatsYearly, stillNeeded, used, whenLine, type FormDraft } from "../../apps/web/src/lib/lore-form.ts";
import { dataOf, detailsOf, repeatSet } from "../../apps/web/src/lib/form-changes.ts";
import { KINDS } from "../../apps/web/src/lib/kinds.ts";
import { checkContent } from "../core/content.ts";
import { CONTENT_KINDS, CONTENT_SUMMARY_MAX, CONTENT_TEXT_MAX, CONTENT_TITLE_MAX } from "../core/store.ts";

const draft = (more: Partial<FormDraft> = {}): FormDraft => ({ kind: "theme", title: "The Spice Shortage", summary: "Spice is scarce.", text: "A convoy was lost.", data: "", starts: "", ends: "", ...more });
const fields = (d: FormDraft) => formProblems(d).map((p) => p.field);

describe("the Lore form's problems", () => {
  it("has the service's limits", () => {
    expect(LIMITS).toEqual({ title: CONTENT_TITLE_MAX, summary: CONTENT_SUMMARY_MAX, text: CONTENT_TEXT_MAX });
  });

  it("asks for a title, a summary and a text, and marks them as empty, not as wrong", () => {
    const problems = formProblems(draft({ title: " ", summary: "", text: "" }));
    expect(problems.map((p) => [p.field, p.empty])).toEqual([["title", true], ["summary", true], ["text", true]]);
    expect(stillNeeded(problems)).toEqual(["Title", "Summary", "Text"]);
    expect(formProblems(draft())).toEqual([]);
  });

  it("says by how much a field is too long", () => {
    const long = draft({ title: "x".repeat(83), summary: "y".repeat(300), text: "z".repeat(8001) });
    expect(problemOf(formProblems(long), "title")).toMatchObject({ empty: false, problem: "3 over the 80 characters a title may have." });
    expect(problemOf(formProblems(long), "summary")).toBeUndefined();
    expect(problemOf(formProblems(long), "text")?.problem).toBe("1 over the 8000 characters a text may have.");
    expect(used(" abc ", "title")).toBe("3 / 80");
  });

  it("asks a server event for its start, and for its end when it names a holiday or counts attendance", () => {
    expect(fields(draft({ kind: "event" }))).toEqual(["starts"]);
    expect(fields(draft({ kind: "event", starts: "2027-03-12T18:00" }))).toEqual([]);
    expect(fields(draft({ kind: "event", starts: "2027-03-12T18:00", data: JSON.stringify({ holiday: "lifeday" }) }))).toEqual(["ends"]);
    expect(problemOf(formProblems(draft({ kind: "event", starts: "2027-03-12T18:00", ends: "2027-03-11T18:00" })), "ends")).toMatchObject({ empty: false, problem: "Ends is before starts." });
    const counted = { attendance: { herald: { planet: "tatooine", x: 3520, z: -4800, mobile: "commoner" }, minutes: 10, reward: { kind: "badge", name: "live_event_badge", count: 1 } } };
    expect(fields(draft({ kind: "event", starts: "2027-03-12T18:00", data: JSON.stringify(counted) }))).toEqual(["ends"]);
    expect(fields(draft({ kind: "event", starts: "2027-03-12T18:00", ends: "2027-03-14T18:00", data: JSON.stringify(counted) }))).toEqual([]);
    const bad = { attendance: { herald: { planet: "tatooine", x: 9000, mobile: "Commoner!" }, minutes: 500, word: "two words" } };
    expect(fields(draft({ kind: "event", starts: "2027-03-12T18:00", ends: "2027-03-14T18:00", data: JSON.stringify(bad) }))).toEqual(["herald-x", "herald-z", "herald-mobile", "attendance-minutes", "attendance-word"]);
    // a herald that is a character of the lore (an agent's draft) is left as it is
    const cast = { attendance: { herald: { planet: "tatooine", x: 1, z: 1, cast: "vess-tarkin" } } };
    expect(fields(draft({ kind: "event", starts: "2027-03-12T18:00", ends: "2027-03-14T18:00", data: JSON.stringify(cast) }))).toEqual([]);
  });

  it("holds an event that comes back every year to what the service asks: both dates, and less than a year between them (#495)", () => {
    const yearly = JSON.stringify({ schedule: { repeat: "yearly" } });
    const iso = (local: string) => (local ? new Date(local).toISOString() : undefined);
    const cases: Array<[string, string, string | undefined]> = [
      ["2026-12-20T12:00", "2027-01-06T12:00", undefined],
      ["2026-12-20T12:00", "", "Needs an end: the time from starts to ends is what comes back each year."],
      ["2026-12-20T12:00", "2027-12-19T12:00", undefined],
      ["2026-12-20T12:00", "2027-12-20T12:00", "From starts to ends must be less than a year: next year's would begin before this one ended."],
      ["2026-12-20T12:00", "2029-01-01T12:00", "From starts to ends must be less than a year: next year's would begin before this one ended."],
      // 29 February: a year on is the 28th
      ["2028-02-29T12:00", "2029-02-28T11:59", undefined],
      ["2028-02-29T12:00", "2029-02-28T12:00", "From starts to ends must be less than a year: next year's would begin before this one ended."],
    ];
    for (const [starts, ends, problem] of cases) {
      const d = draft({ kind: "event", starts, ends, data: yearly });
      expect(problemOf(formProblems(d), "repeat")?.problem, `${starts} ${ends}`).toBe(problem);
      const save = () => checkContent({ kind: "event", title: d.title, summary: d.summary, text: d.text, starts: iso(starts), ends: iso(ends), data: JSON.parse(yearly) }, "an-event");
      if (problem) expect(save, `${starts} ${ends}`).toThrow(/comes back every year/);
      else expect(save, `${starts} ${ends}`).not.toThrow();
      // the same dates on an event that runs once are no problem of the form's
      expect(problemOf(formProblems({ ...d, data: "" }), "repeat")).toBeUndefined();
    }
    expect(stillNeeded(formProblems(draft({ kind: "event", starts: "2026-12-20T12:00", data: yearly })))).toEqual(["Every year"]);
    // no other kind's form looks at it
    expect(formProblems(draft({ kind: "theme", data: yearly }))).toEqual([]);
  });

  it("ticks every year in and out of the event's details, and says under the dates what they will do", () => {
    expect(repeatsYearly("")).toBe(false);
    expect(repeatsYearly("not json")).toBe(false);
    const ticked = dataOf(repeatSet(detailsOf(JSON.stringify({ holiday: "lifeday" })), true));
    expect(JSON.parse(ticked)).toEqual({ holiday: "lifeday", schedule: { repeat: "yearly" } });
    expect(repeatsYearly(ticked)).toBe(true);
    expect(repeatSet(detailsOf(ticked), false)).toEqual({ holiday: "lifeday" });
    expect(repeatSet({ schedule: { repeat: "yearly" } }, false)).toEqual({});
    const event = (more: Partial<FormDraft>) => draft({ kind: "event", starts: "2026-12-20T12:00", ...more });
    expect(whenLine(event({ ends: "2027-01-06T12:00", data: ticked }))).toBe("In force each year from 20 December to 6 January, first in 2026. It starts and stops by itself each year and is never ended.");
    expect(whenLine(event({ ends: "2027-01-06T12:00" }))).toBe("In force once, from its start to its end. After its end this application sets it to ended by itself.");
    expect(whenLine(event({}))).toBe("No end: it stays in force until a person ends it.");
    expect(whenLine(event({ data: ticked }))).toBeUndefined();
    expect(whenLine(event({ starts: "" }))).toBeUndefined();
    expect(whenLine(draft({ kind: "theme", starts: "2026-12-20T12:00" }))).toBeUndefined();
  });

  it("asks a place for its planet and a spot on the map", () => {
    expect(fields(draft({ kind: "place" }))).toEqual(["detail-planet", "detail-x", "detail-z"]);
    expect(formProblems(draft({ kind: "place", data: JSON.stringify({ planet: "tatooine", x: 3900, z: -9000 }) }))).toEqual([{ field: "detail-z", label: "The place's z", problem: "Off the map: from -8000 to 8000.", empty: false }]);
    expect(fields(draft({ kind: "place", data: JSON.stringify({ planet: "tatooine", x: 3900, z: -4600 }) }))).toEqual([]);
  });

  it("holds a character's creature and bearing to the game's way of naming, and asks for neither", () => {
    expect(fields(draft({ kind: "cast" }))).toEqual([]);
    expect(fields(draft({ kind: "cast", data: JSON.stringify({ mobile: "noble", mood: "npc_sitting_chair" }) }))).toEqual([]);
    expect(fields(draft({ kind: "cast", data: JSON.stringify({ mobile: "a noble" }) }))).toEqual(["detail-mobile"]);
  });

  it("asks a playable story for its steps, and looks at no field of an arc's own", () => {
    expect(fields(draft({ kind: "story" }))).toEqual(["story"]);
    expect(fields(draft({ kind: "story", data: JSON.stringify({ quests: [{ title: "The call", steps: [] }] }) }))).toEqual([]);
    expect(fields(draft({ kind: "arc", data: "" }))).toEqual([]);
  });

  it("never asks for more than the service does: an entry the service takes has no problem here", () => {
    const data: Partial<Record<(typeof CONTENT_KINDS)[number], unknown>> = { place: { planet: "tatooine", x: 3900, z: -4600 }, cast: { mobile: "noble", knows: ["The well went dry nine days ago."] } };
    for (const kind of CONTENT_KINDS) {
      if (kind === "arc" || kind === "story") continue;
      const { title, summary, text } = KINDS[kind].example;
      const starts = kind === "event" ? "2027-03-12T18:00:00Z" : undefined;
      // the form's own placeholders are an entry the service saves
      expect(() => checkContent({ kind, title, summary, text, data: data[kind], starts }, "an-example"), kind).not.toThrow();
      expect(formProblems({ kind, title, summary, text, data: data[kind] ? JSON.stringify(data[kind]) : "", starts: starts ? "2027-03-12T18:00" : "", ends: "" }), kind).toEqual([]);
    }
  });
});
