// A suggestion for one field (apps/web/src/lib/suggest.ts, #433): what suggest_field is cut from, that a value it
// suggests is held to the form's rules and the service's check, and that it is not in the form until Use is pressed.
import { describe, expect, it } from "vitest";
import { dataOf, detailsOf } from "../../apps/web/src/lib/form-changes.ts";
import { asked, EMPTY_DRAFT, readBack, started, typed, written, type LoreDraft } from "../../apps/web/src/lib/form-state.ts";
import { applied, setFields, setFieldsTool, type FormCheck } from "../../apps/web/src/lib/form-tools.ts";
import { CONTENT_KINDS } from "../core/store.ts";
import { notSuggestedAnswer, suggestAsk, suggestedAnswer, suggestedFields, suggestField, suggestFieldTool, suggestionGone, suggestionShown, suggestionUsed, type Suggestions } from "../../apps/web/src/lib/suggest.ts";

const draft = (more: Partial<LoreDraft> = {}): LoreDraft => ({ ...EMPTY_DRAFT, summary: "Spice is scarce.", ...more });
const LISTS = { planets: ["naboo", "tatooine"] };

describe("suggest_field", () => {
  it("is cut from set_fields for the kind of entry: the one field as the only choice, and that field's own description for the value", () => {
    const tool = suggestFieldTool("theme", "title", LISTS);
    expect(tool?.name).toBe("suggest_field");
    expect(tool?.parameters).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["field", "value"],
      properties: { field: { type: "string", enum: ["title"] }, value: (setFieldsTool("theme", LISTS).parameters.properties as Record<string, unknown>).title },
    });
    expect(tool?.description).toContain("Sets nothing");
    // each kind offers a suggestion for the fields a person writes in words or picks one name for, and no other
    expect(suggestedFields("theme")).toEqual(["title", "summary", "text"]);
    expect(suggestedFields("cast")).toEqual(["title", "summary", "text", "mobile", "mood"]);
    expect(suggestedFields("arc")).toEqual(["title", "summary", "text", "audience"]);
    for (const kind of CONTENT_KINDS) {
      for (const field of suggestedFields(kind)) expect((suggestFieldTool(kind, field)?.parameters.properties as { value: unknown }).value).toEqual((setFieldsTool(kind).parameters.properties as Record<string, unknown>)[field]);
    }
    // a field of another kind, and one the form sets but does not suggest
    expect(suggestFieldTool("theme", "mobile")).toBeUndefined();
    expect(suggestFieldTool("place", "x")).toBeUndefined();
    expect(suggestAsk("mobile")).toBe("Suggest a value for the field mobile (Appears as) of this form.");
  });

  it("a suggestion is not in the form until Use is pressed", () => {
    const before = draft({ title: "Typed by hand" });
    let form = asked(started(before));
    const built = suggestField(form.draft, { field: "title", value: "The Spice Shortage" }, "title");
    if (!built.ok) throw new Error(built.problems.join(" "));
    expect(built.suggestion).toEqual({ field: "title", value: "The Spice Shortage", shown: "The Spice Shortage" });
    // what the page keeps of the call is the suggestion: the form, what the Writer reads of it, its steps and its marks are as they were
    let shown: Suggestions = suggestionShown({}, built.suggestion);
    expect(form.draft).toEqual(before);
    expect(readBack(form.draft).title).toBe("Typed by hand");
    expect(form.steps).toEqual([]);
    expect(form.marks).toEqual({});
    expect(suggestedAnswer("title")).toBe("Shown beside the field title (Title) for the person to use or dismiss. Nothing was set in the form.");

    // Dismiss: the suggestion is gone and the form is still as it was
    expect(suggestionGone(shown, "title")).toEqual({});
    expect(form.draft.title).toBe("Typed by hand");

    // Use: the person's own change, as when they type; nothing is marked as the Writer's
    const used = suggestionUsed(form.draft, built.suggestion);
    if (!used.ok) throw new Error(used.problems.join(" "));
    form = typed(form, used.draft);
    shown = suggestionGone(shown, "title");
    expect(form.draft).toEqual({ ...before, title: "The Spice Shortage" });
    expect(form.marks).toEqual({});
    expect(shown).toEqual({});
  });

  it("a newer suggestion for a field replaces the one shown, and each field has its own", () => {
    let shown: Suggestions = suggestionShown({}, { field: "title", value: "One", shown: "One" });
    shown = suggestionShown(shown, { field: "summary", value: "A summary.", shown: "A summary." });
    shown = suggestionShown(shown, { field: "title", value: "Two", shown: "Two" });
    expect(Object.keys(shown)).toEqual(["title", "summary"]);
    expect(shown.title?.value).toBe("Two");
    expect(suggestionGone(shown, "title")).toEqual({ summary: { field: "summary", value: "A summary.", shown: "A summary." } });
  });

  it("Use on a field the Writer set before takes its mark away: the value is the person's choice now", () => {
    const first = setFields(draft(), { title: "The Writer's title" });
    if (!first.ok) throw new Error(first.problems.join(" "));
    let form = written(asked(started(draft())), first.draft, "Set the title.");
    expect(Object.keys(form.marks)).toEqual(["title"]);
    const used = suggestionUsed(form.draft, { field: "title", value: "A better title", shown: "A better title" });
    if (!used.ok) throw new Error(used.problems.join(" "));
    form = typed(form, used.draft);
    expect(form.draft.title).toBe("A better title");
    expect(form.marks).toEqual({});
  });

  it("is held to the form's rules like a value that is set: a refused value is not shown", () => {
    const refusal = (args: unknown, field: string, form: LoreDraft = draft()): string[] => {
      const built = suggestField(form, args, field, LISTS);
      return built.ok ? [] : built.problems;
    };
    expect(refusal({ field: "title", value: "x".repeat(83) }, "title")).toEqual(["title: 3 over the 80 characters a title may have."]);
    expect(refusal({ field: "mobile", value: "Tusken Raider" }, "mobile", draft({ kind: "cast" }))[0]).toMatch(/^mobile: /);
    // the field the person asked about, and no other; a value, and not nothing
    expect(refusal({ field: "summary", value: "A summary." }, "title")).toEqual(["The person asked for a suggestion for the field title: give field as title, and its value."]);
    expect(refusal({ field: "title" }, "title")).toEqual(["value: give the value you suggest for title."]);
    expect(refusal({ field: "title", value: "  " }, "title")).toEqual(["value: give the value you suggest for title."]);
    expect(refusal("The Spice Shortage", "title")).toHaveLength(1);
    expect(notSuggestedAnswer(["title: 3 over the 80 characters a title may have.", "lower the reward"])).toBe("Refused, nothing is shown. title: 3 over the 80 characters a title may have. lower the reward. Fix it and suggest again.");
  });

  it("a detail of the entry is suggested and used the same way: a character's creature", () => {
    const cast = draft({ kind: "cast", data: dataOf({ mood: "npc_sitting_chair" }) });
    const built = suggestField(cast, { field: "mobile", value: "tusken_raider" }, "mobile");
    if (!built.ok) throw new Error(built.problems.join(" "));
    expect(detailsOf(cast.data)).toEqual({ mood: "npc_sitting_chair" });
    const used = suggestionUsed(cast, built.suggestion);
    expect(used.ok && detailsOf(used.draft.data)).toEqual({ mood: "npc_sitting_chair", mobile: "tusken_raider" });
  });

  it("goes through the service's check like every form tool: what the game does not have is not shown", async () => {
    const cast = draft({ kind: "cast" });
    const check = async (form: LoreDraft): Promise<FormCheck> => (form.data.includes("krayt_dragn") ? { ok: false, problems: ['the game has no creature "krayt_dragn" (close: krayt_dragon)'] } : { ok: true, problems: [] });
    const refused = await applied({ now: () => cast, build: (form) => suggestField(form, { field: "mobile", value: "krayt_dragn" }, "mobile"), check });
    expect(refused).toEqual({ ok: false, problems: ['the game has no creature "krayt_dragn" (close: krayt_dragon)'] });
    const taken = await applied({ now: () => cast, build: (form) => suggestField(form, { field: "mobile", value: "krayt_dragon" }, "mobile"), check });
    expect(taken.ok).toBe(true);
    // what `applied` hands back is the form that would result: the page shows the suggestion and leaves its own form alone
    expect(cast.data).toBe("");
  });
});
