// The News page's headline form (apps/web/src/lib/news-form.ts, #433): its rules, the form tool the Writer fills
// it in with, and that a value the tool takes is one the service's own check takes.
import { describe, expect, it } from "vitest";
import { asked, canUndo } from "../../apps/web/src/lib/form-state.ts";
import { EMPTY_NEWS, NEWS_LIMITS, newsEntry, newsForm, newsProblems, newsReadBack, newsRefusedLine, newsSetLine, newsTool, setNewsFields, type NewsDraft } from "../../apps/web/src/lib/news-form.ts";
import { newsFields } from "../core/content-form.ts";
import { checkNewsDraft, NEWS_DAYS, NEWS_DAYS_MAX, NEWS_TEXT_MAX } from "../core/news.ts";

const PLANETS = ["naboo", "tatooine"];
const draft = (more: Partial<NewsDraft> = {}): NewsDraft => ({ ...EMPTY_NEWS, ...more });

describe("the headline form", () => {
  it("has the service's limits, and none of its own", () => {
    expect(NEWS_LIMITS).toEqual({ text: NEWS_TEXT_MAX, days: NEWS_DAYS_MAX, daysDefault: NEWS_DAYS });
    expect(EMPTY_NEWS).toEqual({ text: "", planet: "", days: String(NEWS_DAYS) });
  });

  it("says what is wrong as it stands", () => {
    expect(newsProblems(draft())).toEqual([{ field: "text", problem: "A headline is needed.", empty: true }]);
    expect(newsProblems(draft({ text: "x".repeat(NEWS_TEXT_MAX) }))).toEqual([]);
    expect(newsProblems(draft({ text: "x".repeat(NEWS_TEXT_MAX + 4) })).map((p) => p.problem)).toEqual([`4 over the ${NEWS_TEXT_MAX} characters a headline may have.`]);
    expect(newsProblems(draft({ text: "Fine.", days: "61" })).map((p) => p.field)).toEqual(["days"]);
    expect(newsProblems(draft({ text: "Fine.", days: "0" })).map((p) => p.field)).toEqual(["days"]);
    // an empty number field is the default
    expect(newsProblems(draft({ text: "Fine.", days: "" }))).toEqual([]);
    expect(newsEntry(draft({ text: "Fine.", days: "" }))).toEqual({ text: "Fine.", planet: "", days: NEWS_DAYS });
    expect(newsProblems(draft({ text: "Fine.", planet: "hoth" }), PLANETS).map((p) => p.field)).toEqual(["planet"]);
  });
});

describe("set_fields on the headline form", () => {
  it("is described by the service's own description of a headline, with the form's planets as its choices", () => {
    const tool = newsTool(PLANETS);
    const fields = newsFields() as Record<string, { description?: string }>;
    expect(tool.name).toBe("set_fields");
    expect(tool.parameters.properties).toEqual({ text: fields.text, planet: { type: "string", enum: ["", "naboo", "tatooine"], description: fields.planet?.description }, days: fields.days });
    expect(tool.parameters.additionalProperties).toBe(false);
    expect(tool.description).toContain("Publishes nothing");
  });

  it("sets the fields given and leaves the others", () => {
    const before = draft({ days: "3" });
    const set = setNewsFields(before, { text: "The harvest fair opens\n in Theed.", planet: "Naboo" }, PLANETS);
    expect(set).toEqual({ ok: true, set: ["text", "planet"], draft: { text: "The harvest fair opens in Theed.", planet: "naboo", days: "3" } });
    expect(before.text).toBe("");
    expect(setNewsFields(before, { planet: "everywhere", days: 14 }, PLANETS)).toMatchObject({ ok: true, draft: { planet: "", days: "14" } });
  });

  it("refuses the whole call when a value breaks a rule, and what is not one of its fields", () => {
    expect(setNewsFields(draft(), { text: "x".repeat(NEWS_TEXT_MAX + 1), days: 3 })).toEqual({ ok: false, problems: [`text: 1 over the ${NEWS_TEXT_MAX} characters a headline may have.`] });
    expect(setNewsFields(draft(), { text: "  " })).toEqual({ ok: false, problems: ["text: A headline is needed."] });
    expect(setNewsFields(draft(), { days: 61 })).toEqual({ ok: false, problems: [`days: From 1 to ${NEWS_DAYS_MAX} days.`] });
    expect(setNewsFields(draft(), { days: "3" })).toEqual({ ok: false, problems: ["days: give it as a number."] });
    expect(setNewsFields(draft(), { planet: "hoth" }, PLANETS)).toMatchObject({ ok: false });
    expect(setNewsFields(draft(), { state: "published" })).toEqual({ ok: false, problems: ["state: not a field of this form. It has: text, planet, days."] });
    expect(setNewsFields(draft(), {})).toMatchObject({ ok: false });
    for (const wrong of [null, undefined, "text", ["text"]]) expect(setNewsFields(draft(), wrong)).toMatchObject({ ok: false });
  });

  it("takes nothing the service's check would refuse, and refuses nothing it would take", () => {
    const takes = (body: Record<string, unknown>) => {
      try {
        checkNewsDraft(body);
        return true;
      } catch {
        return false;
      }
    };
    const whole = { text: "The harvest fair opens in Theed.", planet: "", days: 7 };
    const tried: Array<Record<string, unknown>> = [{ text: "x".repeat(NEWS_TEXT_MAX) }, { text: "x".repeat(NEWS_TEXT_MAX + 1) }, { text: " " }, { text: "two\nlines" }, { days: 1 }, { days: NEWS_DAYS_MAX }, { days: NEWS_DAYS_MAX + 1 }, { days: 0 }, { planet: "naboo" }, { planet: "" }, { planet: "Naboo" }];
    for (const args of tried) expect([JSON.stringify(args).slice(0, 30), setNewsFields(draft({ text: whole.text }), args, PLANETS).ok]).toEqual([JSON.stringify(args).slice(0, 30), takes({ ...whole, ...args })]);
  });

  it("reads the form back, says what was set in words, and takes a call back", () => {
    expect(newsReadBack(draft())).toEqual({ text: "(empty)", planet: "(everywhere)", days: String(NEWS_DAYS) });
    expect(newsSetLine(["text", "planet", "days"])).toBe("Set the headline, where it is news and how many days it is news.");
    expect(newsRefusedLine(["text: A headline is needed."])).toBe("Refused: Headline: A headline is needed.");
    let state = asked(newsForm.started(draft({ text: "Mine." })));
    const set = setNewsFields(state.draft, { text: "The Writer's.", planet: "naboo" }, PLANETS);
    if (!set.ok) throw new Error("refused");
    state = newsForm.written(state, set.draft, newsSetLine(set.set));
    expect(Object.keys(state.marks)).toEqual(["text", "planet"]);
    // the person changes the planet: its mark goes, the headline's stays
    state = newsForm.typed(state, { planet: "tatooine" });
    expect(Object.keys(state.marks)).toEqual(["text"]);
    const step = state.steps[0];
    if (!step || !canUndo(step)) throw new Error("no step");
    state = newsForm.undone(state, step.id);
    expect(state.draft).toEqual(draft({ text: "Mine.", planet: "" }));
    expect(state.marks).toEqual({});
    // published: nothing left to take back
    expect(newsForm.saved(newsForm.written(state, set.draft, "x"))).toMatchObject({ steps: [], marks: {} });
  });
});
