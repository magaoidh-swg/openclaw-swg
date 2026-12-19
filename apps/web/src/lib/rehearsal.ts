// What the Server lore page's rehearsal card shows (#334), without React: the steps a story can try alone, whether this
// server's ruleset lets a draft be rehearsed, and how a running rehearsal reads. Tested in packages/web/rehearsal.test.ts.

/** A rehearsal, as /api/rehearsals answers it: running, or ended (#379). */
export interface Rehearsal {
  id: string;
  content: string;
  version: number;
  player: string;
  /** Unset from a service before #379: running. */
  state?: "running" | "done" | "abandoned";
  mode?: "story" | "step";
  by?: string;
  until?: string;
  /** The quest (from 1) and the journal task it is on. */
  quest: number;
  task: number;
  chronicle?: string;
  log: string[];
}

/** One step of a story's plan a person can try alone: its quest and step (from 1) and a line to choose it by. */
export interface StepChoice {
  quest: number;
  step: number;
  label: string;
}

/** The steps of a story's plan (its data, as text), in order; none when it cannot be read. */
export function planSteps(data: string): StepChoice[] {
  try {
    const plan = JSON.parse(data) as { quests?: Array<{ title?: string; steps?: Array<{ kind?: string; title?: string }> }> };
    return (plan.quests ?? []).flatMap((q, qi) =>
      (q.steps ?? []).map((s, si) => ({ quest: qi + 1, step: si + 1, label: `Quest ${qi + 1}, step ${si + 1}: ${s.title ?? "?"} (${s.kind ?? "?"})` })),
    );
  } catch {
    return [];
  }
}

/** Whether this server's ruleset lets a draft be rehearsed, and the sentence when it does not. */
export function rehearsalsOn(rules: { ruleset: string; switches: Array<{ id: string; value: string }>; rulesets: Array<{ id: string; label: string }> } | undefined): { on: boolean; why?: string } {
  const value = rules?.switches.find((s) => s.id === "rehearsals")?.value;
  if (value === "on") return { on: true };
  const label = rules?.rulesets.find((r) => r.id === rules.ruleset)?.label;
  return { on: false, why: label ? `Rehearsals are off under this server's ruleset (${label}): a draft is not played in game. The Rules page changes it.` : "This server does not rehearse drafts in game." };
}

/** How many ended rehearsals of one draft its page shows, newest first. */
export const ENDED_SHOWN = 3;

/** The ended rehearsals of one draft, newest first, as many as its page shows (#379). */
export function endedOf(ended: Rehearsal[] | undefined, content: string): Rehearsal[] {
  return (ended ?? []).filter((r) => r.content === content && r.state !== "running").slice(0, ENDED_SHOWN);
}

/**
 * An ended rehearsal in one line (#379): who, what, and how it ended, from its log's last `closed:` line. `time`
 * formats a time of day; a log line starts with its time, `2026-12-17T20:17:30Z closed: …`.
 */
export function endedLine(r: Rehearsal, time: (iso: string) => string): string {
  const what = r.mode === "step" ? "a step alone" : "the whole story";
  const closed = [...r.log].reverse().find((line) => / closed: /.test(line));
  const at = closed ? /^(\S+Z) /.exec(closed)?.[1] : undefined;
  const how = closed ? closed.replace(/^\S+ closed: /, "") : r.state === "done" ? "played to the end" : undefined;
  return `${r.player}: ${what}, ended${at ? ` at ${time(at)}` : ""}${how ? `: ${how}` : ""}.`;
}

/** A running rehearsal in one line. `time` formats a time of day. */
export function rehearsalLine(r: Rehearsal, time: (iso: string) => string): string {
  const what = r.mode === "step" ? "a step alone, no quest in the journal" : "the whole story, in the journal, nothing paid";
  return `${r.player}: ${what}, quest ${r.quest}${r.by ? `, started by ${r.by}` : ""}${r.until ? `; ends by itself at ${time(r.until)}` : ""}.`;
}
