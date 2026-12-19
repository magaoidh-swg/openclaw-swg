// A theme's time on the Server lore page (#486): the sentence under it, its headlines, the form's own rules for it, and
// set_fields on a theme's form. What the form takes is what the service takes (`checkContent`), and the other way.
import { describe, expect, it } from "vitest";
import { HEADLINE_MAX, hasTime, headlineSet, headlinesOf, themeTimeLine } from "../../apps/web/src/lib/theme-time.ts";
import { formProblems, problemOf, type FormDraft } from "../../apps/web/src/lib/lore-form.ts";
import { readSchedule, writeSchedule } from "../../apps/web/src/lib/schedule.ts";
import { setFields } from "../../apps/web/src/lib/form-tools.ts";
import { EMPTY_DRAFT, entryOf, readBack, type LoreDraft } from "../../apps/web/src/lib/form-state.ts";
import { checkContent, ContentProblem } from "../core/content.ts";
import { NEWS_TEXT_MAX } from "../core/news.ts";

const theme = (more: Partial<FormDraft> = {}): FormDraft => ({ kind: "theme", title: "The long winter", summary: "Snow on Naboo.", text: "The lakes freeze.", data: "", starts: "", ends: "", ...more });
const fields = (d: FormDraft) => formProblems(d).map((p) => p.field);
/** What the service says of the same theme: taken, or the sentence it refuses it with. */
function saves(d: FormDraft): true | string {
  try {
    checkContent({ kind: d.kind, title: d.title, summary: d.summary, text: d.text, data: d.data ? JSON.parse(d.data) : undefined, ...(d.starts ? { starts: new Date(d.starts).toISOString() } : {}), ...(d.ends ? { ends: new Date(d.ends).toISOString() } : {}) }, "the-long-winter");
    return true;
  } catch (e) {
    if (e instanceof ContentProblem) return e.message;
    throw e;
  }
}

describe("a theme's time on the form", () => {
  it("with no time says so in those words: always in force, as before", () => {
    expect(hasTime(theme())).toBe(false);
    expect(themeTimeLine(theme())).toBe("No time: always in force, as a setting is, while it is approved and switched on. Give it dates, a season, an event, an arc or a fact of the game, and it is told only then.");
    expect(saves(theme())).toBe(true);
  });

  it("says what each word of its time will do, all of them at once, with the names the page knows", () => {
    const titles = new Map([
      ["life-day", "Life Day"],
      ["the-raids", "The raids"],
    ]);
    const yearly = theme({ starts: "2026-12-20T00:00", ends: "2027-01-06T00:00", data: JSON.stringify({ schedule: { repeat: "yearly" } }) });
    expect(themeTimeLine(yearly)).toMatch(/^In force each year from 20 December to 6 January, first in 2026; it comes back by itself and is never ended\./);
    const during = theme({ data: JSON.stringify({ schedule: { during: "life-day", with: "the-raids" } }) });
    expect(themeTimeLine(during, titles)).toMatch(/^In force while the event Life Day is in force, and while the arc The raids runs\./);
    const after = theme({ data: JSON.stringify({ schedule: { follows: [{ arc: ["the-raids"], outcomes: ["fell"], afterDays: 2 }], maxDays: 30 } }) });
    expect(themeTimeLine(after, titles)).toMatch(/^In force after The raids ended with fell, 2 days later, for 30 days\./);
    const until = theme({ data: JSON.stringify({ schedule: { until: { kind: "resource", type: "Oxaxis", planet: "naboo", days: 3 } } }) });
    expect(themeTimeLine(until)).toMatch(/^In force until Oxaxis has 3 days left or fewer on naboo\./);
    for (const d of [yearly, during, after, until]) expect(saves(d), d.data).toBe(true);
  });

  it("keeps nothing empty in its schedule: a fact of the game without a resource type is no fact", () => {
    expect(writeSchedule("", { until: { planet: "naboo" } })).toBe("{}");
    expect(JSON.parse(writeSchedule("", { until: { type: "Oxaxis", days: undefined } }))).toEqual({ schedule: { until: { type: "Oxaxis", kind: "resource" } } });
    expect(readSchedule(JSON.stringify({ schedule: { with: "the-raids" } }))).toEqual({ with: "the-raids" });
  });

  it("holds the same rules as the service: every year needs both dates, the days after an arc need the arc", () => {
    const yearly = JSON.stringify({ schedule: { repeat: "yearly" } });
    for (const d of [theme({ data: yearly }), theme({ data: yearly, starts: "2026-12-20T00:00" }), theme({ data: yearly, ends: "2027-01-06T00:00" })]) {
      expect(fields(d)).toEqual(["repeat"]);
      expect(saves(d)).toMatch(/schedule\.repeat: a theme that comes back every year needs starts and ends/);
    }
    const days = theme({ data: JSON.stringify({ schedule: { maxDays: 5 } }) });
    expect(problemOf(formProblems(days), "theme-maxdays")?.problem).toBe("Choose the arc it follows first: the days are counted from its end.");
    expect(saves(days)).toMatch(/schedule\.maxDays: for a theme/);
  });

  it("keeps two headlines, each one line of the news' length", () => {
    expect(HEADLINE_MAX).toBe(NEWS_TEXT_MAX);
    const one = headlineSet({}, "begins", "Snow falls on Theed.");
    expect(one).toEqual({ headlines: { begins: "Snow falls on Theed." } });
    expect(headlineSet(one, "begins", "")).toEqual({});
    expect(headlinesOf(JSON.stringify({ headlines: { begins: "A", ends: "" } }))).toEqual({ begins: "A" });
    const long = theme({ data: JSON.stringify({ headlines: { ends: "x".repeat(HEADLINE_MAX + 1) } }) });
    expect(fields(long)).toEqual(["headline-ends"]);
    expect(saves(long)).not.toBe(true);
    const fits = theme({ data: JSON.stringify({ headlines: { begins: "x".repeat(HEADLINE_MAX), ends: "The thaw." } }) });
    expect(fields(fits)).toEqual([]);
    expect(saves(fits)).toBe(true);
    // a line break is a space in the news, as the service prints it: neither refuses it
    const broken = theme({ data: JSON.stringify({ headlines: { begins: `${"x".repeat(HEADLINE_MAX - 2)}\n\n b` } }) });
    expect(fields(broken)).toEqual([]);
    expect(saves(broken)).toBe(true);
  });
});

describe("set_fields on a theme's form (#486)", () => {
  const draft = (more: Partial<LoreDraft> = {}): LoreDraft => ({ ...EMPTY_DRAFT, kind: "theme", title: "The long winter", summary: "Snow on Naboo.", text: "The lakes freeze.", ...more });

  it("sets its dates, its time and its headlines, each replaced whole, and reads them back", () => {
    const done = setFields(draft(), { starts: "2026-12-20T00:00:00Z", ends: "2027-01-06T00:00:00Z", schedule: { repeat: "yearly", during: "life-day" }, headlines: { begins: "Snow falls on Theed." } });
    expect(done).toMatchObject({ ok: true, set: ["starts", "ends", "schedule", "headlines"] });
    if (!done.ok) throw new Error("refused");
    expect(entryOf(done.draft).data).toEqual({ schedule: { repeat: "yearly", during: "life-day" }, headlines: { begins: "Snow falls on Theed." } });
    expect(readBack(done.draft)).toMatchObject({ starts: "2026-12-20T00:00:00.000Z", ends: "2027-01-06T00:00:00.000Z", schedule: '{"repeat":"yearly","during":"life-day"}', headlines: '{"begins":"Snow falls on Theed."}' });
    // replaced whole: {} is no time at all, and a headline left out is taken out
    const again = setFields(done.draft, { schedule: {}, headlines: { ends: "The thaw." } });
    if (!again.ok) throw new Error("refused");
    expect(entryOf(again.draft).data).toEqual({ headlines: { ends: "The thaw." } });
  });

  it("refuses what the form would show as wrong, and names the field", () => {
    expect(setFields(draft(), { schedule: { repeat: "yearly" } })).toEqual({ ok: false, problems: ["schedule: Needs a start and an end: the time from starts to ends is what comes back each year."] });
    expect(setFields(draft(), { schedule: { maxDays: 5 } })).toEqual({ ok: false, problems: ["schedule: Choose the arc it follows first: the days are counted from its end."] });
    expect(setFields(draft(), { headlines: { begins: "x".repeat(HEADLINE_MAX + 1) } })).toMatchObject({ ok: false, problems: [expect.stringMatching(/^headlines: 1 over the/)] });
    expect(setFields(draft(), { headlines: { middle: "x" } })).toEqual({ ok: false, problems: ["headlines: begins and ends only, not middle."] });
    expect(setFields(draft(), { schedule: "yearly" })).toEqual({ ok: false, problems: ["schedule: give it as an object with its fields."] });
    expect(setFields(draft(), { repeat: "yearly" })).toMatchObject({ ok: false, problems: [expect.stringMatching(/^repeat: not a field of this form/)] });
  });
});
