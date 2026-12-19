// The plain forms the Writer fills (#481, step 5), as each page declares them: which field is free text it may set
// (`direct`), which one direction of a field is safe from the saved value (`safe`), and, by leaving the rest
// undeclared, which are proposals. Kept here, apart from the pages, so that packages/web/page-form.test.ts tests the
// very declarations the pages use: a change that could loosen the server is a proposal on every one of them.
// No React and only lib imports, so it is tested as it is.
import { ACCESS, ACCESS_WORDS, LIMIT_WORDS } from "./names";
import type { PlainField, PlainForm } from "./page-form";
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

/** The arc schedule's fields on Settings (components/arc-schedule.tsx): the switch is saved as it is changed, so always proposed. */
const SCHEDULE_FIELDS: readonly PlainField[] = [
  { name: "on", label: "Arcs start and end by their schedules", type: "switch" },
  { name: "at_once", label: "Arcs at once", type: "number", min: 1, max: 20, safe: fewer },
];

/**
 * The providers the Writer may propose for a job: the hosted ones reached with a key. A model on the person's own
 * machine (Ollama), and another OpenAI-compatible server (which may be one), are chosen by the person on the page and
 * never proposed: the Writer must never be the one who puts a live job on a local model.
 */
export const PROPOSED_PROVIDERS = ["anthropic", "openai", "xai"] as const;
/** The efforts a job may name (the Studio's `Effort`). */
export const EFFORTS = ["default", "low", "medium", "high", "xhigh", "max"] as const;
/** A model's id as a provider names one: letters, digits and . _ : / @ - */
export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$/;

/** A job of the Studio as the Settings page shows it: its id and what it is called. */
export interface JobShown {
  job: string;
  label: string;
}
/** A provider as the Settings page shows it: whether its key or address is set, and the efforts it takes. */
export interface ProviderShown {
  id: string;
  label: string;
  ready: boolean;
  efforts: readonly string[];
}

/** The three fields of one job's model, by the job: `<job>_provider`, `<job>_model`, `<job>_effort`. */
export const jobField = (job: string, part: "provider" | "model" | "effort"): string => `${job}_${part}`;

/**
 * One job's model (Settings, "A model for each job"): which provider, which model, how much effort. Every one of them
 * changes what a model costs and who is paid, so each is a proposal the person takes with Use, and saves with the job's
 * own Save. A provider that is not set up here, a local one, or an effort the provider does not take is refused.
 */
function jobFields(job: JobShown, providers: readonly ProviderShown[]): PlainField[] {
  const by = new Map(providers.map((p) => [p.id, p]));
  const providerOf = (f: Readonly<Record<string, string>>) => by.get(f[jobField(job.job, "provider")] ?? "");
  return [
    {
      name: jobField(job.job, "provider"),
      label: `${job.label}: provider`,
      type: "choice",
      choices: PROPOSED_PROVIDERS.map((id) => ({ value: id, label: by.get(id)?.label ?? id })),
      problem: (value) => (by.get(value)?.ready ? undefined : `${by.get(value)?.label ?? value} is not set up on this server: its key is set under Providers first, by the person`),
    },
    {
      name: jobField(job.job, "model"),
      label: `${job.label}: model`,
      type: "text",
      max: 100,
      problem: (value, f) => {
        if (!MODEL_ID.test(value)) return `${job.label}: model is a model's id as its provider names it, such as claude-sonnet-5-5`;
        // the model goes with the provider the form would hold: a local one's model is the person's choice alone
        const provider = f[jobField(job.job, "provider")] ?? "";
        return (PROPOSED_PROVIDERS as readonly string[]).includes(provider) ? undefined : `${job.label} runs on ${by.get(provider)?.label ?? provider}, whose models the person chooses: propose a hosted provider (${PROPOSED_PROVIDERS.join(", ")}) with the model`;
      },
    },
    {
      name: jobField(job.job, "effort"),
      label: `${job.label}: effort`,
      type: "choice",
      choices: EFFORTS.map((e) => ({ value: e, label: e })),
      problem: (value, f) => {
        const p = providerOf(f);
        return !p || p.efforts.includes(value) ? undefined : `${p.label} takes the efforts ${p.efforts.join(", ")}`;
      },
    },
  ];
}

/**
 * The Settings page's one form (#481, step 5): the arc schedule (on a server with arcs) and the model of each job the
 * Studio lists. A page lends the Writer one form at a time, so the page's two parts are one form.
 */
export function settingsForm(o: { schedule: boolean; jobs: readonly JobShown[]; providers: readonly ProviderShown[] }): PlainForm {
  return { kind: "settings", fields: [...(o.schedule ? SCHEDULE_FIELDS : []), ...o.jobs.flatMap((j) => jobFields(j, o.providers))] };
}

/**
 * Every job of the Studio and what it is called (`JOBS` in apps/studio/src/studio/models.py; the Studio's test holds
 * the generated definition to it), and the hosted providers' names: what the service's definition of the Settings
 * form is made from (scripts/page-registry.ts). The page draws the form from what the Studio says it has.
 */
export const STUDIO_JOBS: readonly JobShown[] = [
  { job: "chat", label: "Writers' room chat" },
  { job: "story", label: "Writing a story" },
  { job: "arc", label: "Writing an arc" },
  { job: "suggest", label: "Suggesting a value for one field" },
  { job: "voice", label: "A character answering a player" },
  { job: "answer", label: "Answering a player in game" },
  { job: "news", label: "Writing the news" },
  { job: "review", label: "Reviewing feedback" },
];
const HOSTED_NAMES: Readonly<Record<(typeof PROPOSED_PROVIDERS)[number], string>> = { anthropic: "Anthropic (Claude)", openai: "OpenAI", xai: "xAI (Grok)" };

/** The Settings form as the service defines its tool: the schedule and every job, with the hosted providers. */
export const settingsDefinition = (): PlainForm =>
  settingsForm({ schedule: true, jobs: STUDIO_JOBS, providers: PROPOSED_PROVIDERS.map((id) => ({ id, label: HOSTED_NAMES[id], ready: true, efforts: EFFORTS })) });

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
