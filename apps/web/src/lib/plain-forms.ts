// The plain forms the Writer fills (#481, step 5), as each page declares them: which field is free text it may set
// (`direct`), which one direction of a field is safe from the saved value (`safe`), and, by leaving the rest
// undeclared, which are proposals. Kept here, apart from the pages, so that packages/web/page-form.test.ts tests the
// very declarations the pages use: a change that could loosen the server is a proposal on every one of them.
// No React and only lib imports, so it is tested as it is.
import { ACCESS, ACCESS_WORDS, LIMIT_WORDS } from "./names";
import type { PlainForm } from "./page-form";
import { datesProblem } from "./roadmap";
import { loosens, type RulesView } from "./rules";
import { CLOSED_AS } from "./tickets";

/** How wide each choice of who may use a name is: a wider one loosens the server. */
const WIDTH: Readonly<Record<string, number>> = { list: 0, staff: 1, everyone: 2 };
/** The one way the Writer may change who may use a name without a proposal: to a narrower choice than the saved one. */
export const narrower = (value: string, saved: string): boolean => (WIDTH[value] ?? 2) < (WIDTH[saved] ?? 2);
/** The one way the Writer may change how many arcs run at once without a proposal: fewer than are saved. */
export const fewer = (value: string, saved: string): boolean => /^\d+$/.test(value) && /^\d+$/.test(saved) && Number(value) < Number(saved);

/**
 * A name's form (pages/names.tsx). The greeting is free text; who may use it, the characters it is for, whether it is
 * on, and every limit are proposed, but for a narrower "who may use it" and a name switched off. A new name's name is
 * an identifier: proposed.
 */
export function nameForm(entry?: string): PlainForm {
  return {
    kind: "name",
    ...(entry ? { entry } : {}),
    fields: [
      ...(entry ? [] : [{ name: "name", label: "Name in game", type: "text" as const, max: 40 }]),
      { name: "access", label: "Who may use it", type: "choice", choices: ACCESS.map((a) => ({ value: a, label: ACCESS_WORDS[a].label })), safe: narrower },
      { name: "characters", label: "The characters it is for (when who may use it is the characters you name), by name, separated by commas", type: "text", max: 2000 },
      { name: "on", label: "Switched on", type: "switch", safe: (value) => value === "off" },
      { name: "greeting", label: "Greeting", type: "text", max: 200, direct: true },
      ...LIMIT_WORDS.map((l) => ({ name: l.key, label: `${l.label} (empty: the default)`, type: "number" as const, min: l.min, max: l.max })),
    ],
  };
}

/** The arc schedule on Settings (components/arc-schedule.tsx): the switch is saved as it is changed, so always proposed. */
export const scheduleForm = (): PlainForm => ({
  kind: "arc_schedule",
  fields: [
    { name: "on", label: "Arcs start and end by their schedules", type: "switch" },
    { name: "at_once", label: "Arcs at once", type: "number", min: 1, max: 20, safe: fewer },
  ],
});

/** One arc's dates on the roadmap (pages/roadmap.tsx): every date is proposed, and checked with the other two. */
export function datesForm(entry: string): PlainForm {
  const together = (_: string, f: Readonly<Record<string, string>>) => datesProblem(f.not_before ?? "", f.start_by ?? "", f.end_by ?? "") ?? undefined;
  return {
    kind: "arc_dates",
    entry,
    fields: [
      { name: "not_before", label: "Not before", type: "date", problem: together },
      { name: "start_by", label: "Start by", type: "date", problem: together },
      { name: "end_by", label: "End by", type: "date", problem: together },
    ],
  };
}

/** A ticket's answer (pages/tickets.tsx): the note and the summary are free text, how it is closed is proposed. */
export function ticketForm(entry: string, open: boolean): PlainForm {
  return {
    kind: "ticket",
    entry,
    fields: [
      { name: "note", label: "Note", type: "text", max: 2000, direct: true },
      ...(open
        ? [
            { name: "closed_as", label: "How it ended", type: "choice" as const, choices: CLOSED_AS.map((c) => ({ value: c.value, label: c.label })) },
            { name: "summary", label: "Summary", type: "text" as const, max: 2000, direct: true as const },
          ]
        : []),
    ],
  };
}

/** The Rules (pages/rules.tsx): every change there is saved at once, so nothing is set. */
export function rulesForm(v: Pick<RulesView, "ruleset" | "rulesets" | "switches">): PlainForm {
  return {
    kind: "rules",
    proposeOnly: true,
    fields: [
      { name: "profile", label: "Profile", type: "choice", choices: v.rulesets.map((r) => ({ value: r.id, label: r.label })) },
      ...(v.ruleset === "custom" ? v.switches.map((s) => ({ name: s.id, label: s.title, type: "choice" as const, choices: s.values.map((x) => ({ value: x.value, label: `${x.label}${loosens(s, x.value) ? " (looser)" : ""}` })) })) : []),
    ],
  };
}
