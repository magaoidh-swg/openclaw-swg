// The form tools (apps/web/src/lib/form-tools.ts, #433): what the Writer may set in an open form, and that a value
// it sets is held to the rules of a typed one and to what the service refuses on save.
import { describe, expect, it } from "vitest";
import { COMMON_FIELDS, fieldWords, FORM_STEPS, problemWords, refusedAnswer, refusedLine, SET_FIELDS, setAnswer, setFields, setLine } from "../../apps/web/src/lib/form-tools.ts";
import { asked, EMPTY_DRAFT, started, typed, undoneTurn, written, type LoreDraft } from "../../apps/web/src/lib/form-state.ts";
import { formProblems } from "../../apps/web/src/lib/lore-form.ts";
import { commonFields } from "../core/content-form.ts";
import { checkContent } from "../core/content.ts";

const draft = (more: Partial<LoreDraft> = {}): LoreDraft => ({ ...EMPTY_DRAFT, summary: "Spice is scarce.", ...more });

describe("set_fields", () => {
  it("is described by the service's own description of the common fields", () => {
    expect(SET_FIELDS.name).toBe("set_fields");
    expect(SET_FIELDS.parameters.properties).toEqual(commonFields());
    expect(Object.keys(SET_FIELDS.parameters.properties)).toEqual([...COMMON_FIELDS]);
    expect(SET_FIELDS.parameters.additionalProperties).toBe(false);
    expect(SET_FIELDS.description).toContain("Saves nothing");
    expect(FORM_STEPS).toBeGreaterThan(2);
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
    expect(setFields(draft(), { kind: "arc" })).toEqual({ ok: false, problems: ["kind: not a field this tool sets. It sets: title, summary, text."] });
    expect(setFields(draft(), { data: "{}", title: "Fine" })).toMatchObject({ ok: false });
    expect(setFields(draft(), { title: 7 })).toEqual({ ok: false, problems: ["title: give it as text."] });
    expect(setFields(draft(), {})).toEqual({ ok: false, problems: ["Nothing to set: give at least one of title, summary, text."] });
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
    const set = setFields(draft(), { title: "The Spice Shortage" });
    if (!set.ok) throw new Error("refused");
    const taken = setAnswer(set.draft, set.set, { ok: true, problems: [], unconfirmed: [{ kind: "creature", name: "womp_rat", why: "this server has no game to ask" }] });
    expect(taken.split("\n")).toEqual([
      "Set in the form: title. Nothing was saved: the person saves.",
      "THE FORM NOW",
      "- title: The Spice Shortage",
      "- summary: Spice is scarce.",
      "- text: (empty)",
      "- planets: (everywhere)",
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
    expect(setLine(["title", "text"])).toBe("The Writer set the title and the text. Read it, change what you like, then save.");
    expect(refusedLine(["title: 3 over the 80 characters a title may have.", "kind: not a field this tool sets. It sets: title, summary, text."])).toBe(
      "A value the Writer wanted to set was refused, so the form was left as it was: Title: 3 over the 80 characters a title may have. kind: not a field this tool sets. It sets: title, summary, text.",
    );
    for (const line of [setLine(["title"]), refusedLine(["title: x"])]) expect(line).not.toMatch(/[{}[\]"]/);
  });

  it("says what went wrong with a turn in a sentence, never as JSON", () => {
    expect(problemWords(new Error('Status 409: {"detail":"The turn that was filling this form has ended."}'))).toBe("The turn that was filling this form has ended.");
    expect(problemWords(new Error('Status 404: {"detail":"no such conversation"}'))).toBe("No such conversation");
    expect(problemWords(new Error('Status 422: {"detail":[{"loc":["body"],"msg":"x"}]}'))).toBe("The Studio did not take the request (422). Try again; if it stays, look at the Studio page.");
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
