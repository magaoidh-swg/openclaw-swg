// What the Lore form says is wrong while a person types (apps/web/src/lib/lore-form.ts, #430). The service decides
// on save: what the form asks for is never more than `checkContent` asks, and its limits are the service's.
import { describe, expect, it } from "vitest";
import { formProblems, LIMITS, problemOf, stillNeeded, strayDetails, strayWords, used, type FormDraft } from "../../apps/web/src/lib/lore-form.ts";
import { KINDS } from "../../apps/web/src/lib/kinds.ts";
import { checkContent, ContentProblem } from "../core/content.ts";
import { KIND_DATA_FIELDS, strayFields } from "../core/kind-fields.ts";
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

  it("lists what an entry holds and its kind does not have, and holds the save back until it is taken out (#494)", () => {
    // an entry kept from before the service refused such a field
    const kept = draft({ kind: "cast", data: JSON.stringify({ mobile: "noble", owes: "a smuggler", debt: 5000 }) });
    expect(strayDetails("cast", kept.data)).toEqual(["owes", "debt"]);
    expect(formProblems(kept)).toEqual([{ field: "details-stray", label: "Take out owes and debt", problem: "owes and debt are not fields of this kind of entry, and the entry cannot be saved while they are here. Take them out; if what they say matters, write it into the text or a field above first.", empty: false }]);
    expect(stillNeeded(formProblems(kept))).toEqual(["Take out owes and debt"]);
    expect(problemOf(formProblems(draft({ data: JSON.stringify({ faction: "hutt" }) })), "details-stray")?.problem).toBe("faction is not a field of this kind of entry, and the entry cannot be saved while it is here. Take it out; if what it says matters, write it into the text or a field above first.");
    // taken out, nothing stands in the way
    expect(formProblems(draft({ kind: "cast", data: JSON.stringify({ mobile: "noble" }) }))).toEqual([]);
    // what the service writes itself is the kind's own: a good spot, an arc drafted from a pattern
    expect(strayDetails("place", JSON.stringify({ planet: "tatooine", x: 1, z: 2, seen: { at: "2026-12-18T10:00:00.000Z", from: "arc:x:1:0", what: "a camp" } }))).toEqual([]);
    expect(strayDetails("arc", JSON.stringify({ phases: [], from: { pattern: "a-rare-vein", type: "Oxaxis", planet: "naboo" }, mood: "grim" }))).toEqual(["mood"]);
    expect(fields(draft({ kind: "arc", data: JSON.stringify({ phases: [{ title: "The raids", text: "Raiders gather." }], mood: "grim" }) }))).toEqual(["details-stray"]);
    // a playable story's fields are its plan's: the service's check names them
    expect(strayDetails("story", JSON.stringify({ quests: [], anything: 1 }))).toEqual([]);
    // a name every object answers to is no field of the service's
    expect(strayDetails("place", '{"planet":"tatooine","x":1,"z":2,"constructor":1,"toString":"x","__proto__":{"seen":1}}')).toEqual(["constructor", "toString", "__proto__"]);
    // details that cannot be read hold nothing
    expect(strayDetails("cast", "{not json")).toEqual([]);
  });

  it("says what a field to take out holds, in words", () => {
    expect([strayWords("a smuggler"), strayWords(" "), strayWords(5000), strayWords(true), strayWords(false), strayWords(null)]).toEqual(["a smuggler", "(empty)", "5000", "yes", "no", "(empty)"]);
    expect([strayWords(["hutt", "rebel", 3]), strayWords([]), strayWords([{ a: 1 }]), strayWords({ a: 1, b: 2 })]).toEqual(["hutt; rebel; 3", "a list of 0", "a list of 1", "a group of 2 fields"]);
  });

  it("names a field to take out exactly when the service refuses the entry for it, kind by kind (#494)", () => {
    const least: Partial<Record<(typeof CONTENT_KINDS)[number], Record<string, unknown>>> = { place: { planet: "tatooine", x: 3900, z: -4600 }, arc: { phases: [{ title: "The raids", text: "Raiders gather." }] } };
    for (const kind of CONTENT_KINDS) {
      if (kind === "story") continue;
      const { title, summary, text } = KINDS[kind].example;
      const starts = kind === "event" ? "2027-03-12T18:00:00Z" : undefined;
      const { fields: own, service = {} } = KIND_DATA_FIELDS[kind];
      // every field any kind has, one the service writes, and one nobody has
      for (const key of [...new Set(Object.values(KIND_DATA_FIELDS).flatMap((k) => [...k.fields, ...Object.keys(k.service ?? {})])), "anything"]) {
        const data = { ...least[kind], [key]: least[kind]?.[key] ?? "x" };
        const mine = own.includes(key) || key in service;
        expect(strayDetails(kind, JSON.stringify(data)), `${kind}.${key}`).toEqual(mine ? [] : [key]);
        expect(strayDetails(kind, JSON.stringify(data)), `${kind}.${key}`).toEqual(strayFields(kind, data));
        if (mine) continue;
        // the service refuses it: for this field, or for something it says first
        let said = "";
        try {
          checkContent({ kind, title, summary, text, data, starts }, "an-example");
        } catch (e) {
          if (!(e instanceof ContentProblem)) throw e;
          said = e.message;
        }
        expect(said, `${kind}.${key}`).not.toBe("");
      }
      expect(() => checkContent({ kind, title, summary, text, data: { ...least[kind], anything: 1 }, starts }, "an-example"), kind).toThrow(/data\.anything is not a field of/);
    }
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
