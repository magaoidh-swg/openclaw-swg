// What the Lore form says is wrong while a person types (apps/web/src/lib/lore-form.ts, #430). The service decides
// on save: what the form asks for is never more than `checkContent` asks, and its limits are the service's.
import { describe, expect, it } from "vitest";
import { formProblems, LIMITS, problemOf, stillNeeded, used, type FormDraft } from "../../apps/web/src/lib/lore-form.ts";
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
