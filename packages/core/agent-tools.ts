/**
 * A person's choice of an agent's tools (#427): under the Custom profile of the ruleset, each tool of an
 * agent's role can be switched off. What is stored is what is taken away, never what is given: the row
 * `agent.tools.off.<mode>` of the store's `setting` table lists tool names. So a person can never give an
 * agent a tool outside its role (such a name is refused when saved, and ignored when read), and a tool a
 * later version adds to a role is on until a person switches it off.
 *
 * Pure: no I/O, no clock. agent-tools-now.ts reads and writes the rows; roles.ts (`roleView`) leaves a tool
 * that is off out of what the agent is offered, and refuses a call to it before the approval policy. Nothing
 * here is a sentence in a prompt.
 */
import type { Role, RoleBook } from "./roles.js";
import { rulesetFrom, type RulesetConfig, type SettingRow } from "./ruleset.js";

/** The setting row of one mode's tools that are switched off: a JSON list of tool names. */
export const TOOLS_OFF_KEY = "agent.tools.off";
export const toolsOffKey = (mode: string): string => `${TOOLS_OFF_KEY}.${mode}`;

/**
 * The mode whose row holds a role: its own, or, for the words-only part of another mode (the narrator, #326), that
 * mode's. A tool taken from the Game Master is taken from its names set to start words only too.
 */
export const toolsMode = (role: Pick<Role, "name" | "folded">): string => role.folded ?? role.name;

/** What a tool is, for the headings of an agent's list on the Rules page, in the page's order. */
export const TOOL_GROUPS = [
  { id: "reads", title: "Reads" },
  { id: "messages", title: "Messages to players" },
  { id: "gifts", title: "Gifts" },
  { id: "characters", title: "Changes to a character" },
  { id: "world", title: "World changes" },
  { id: "stories", title: "Stories and quests" },
  { id: "tickets", title: "Tickets and notes" },
  { id: "writing", title: "Writing" },
  { id: "code", title: "Code and commands" },
  { id: "other", title: "Other" },
] as const;
export type ToolGroup = (typeof TOOL_GROUPS)[number]["id"];

/**
 * The heading a tool stands under, from what the service knows of it. For a role that may use the tool only with
 * values that change nothing (its `only`: QA's `story` with read and list), it is a read. Else a tool that gives is
 * a gift (the driver's `gives`), then what the driver says the tool is, for this role (`group`), then a read for a
 * tool that changes nothing whatever its arguments (the driver's `changes`). `other` only for a tool its driver has
 * not said anything about: each driver's roles.test.ts fails on one.
 */
export function groupOf(book: Pick<RoleBook, "changes" | "gives" | "group">, tool: string, role?: Pick<Role, "name" | "only">): ToolGroup {
  const only = role?.only?.[tool];
  if (only && only.values.every((v) => !book.changes(tool, { [only.arg]: v }))) return "reads";
  if (book.gives?.(tool, {})) return "gifts";
  const said = book.group?.(tool, role);
  if (said) return said;
  return book.changes(tool, {}) ? "other" : "reads";
}

/**
 * The tools of a role that are never switched off, each with why, for the page to show beside the disabled
 * checkbox. Decided here and nowhere else: without them a person makes an agent that can fix nothing, or answers
 * nobody.
 */
export function mustStay(role: Pick<Role, "tools" | "changes" | "free">): Record<string, string> {
  const out: Record<string, string> = {};
  const has = (tool: string) => role.tools === "all" || role.tools.includes(tool);
  if (role.changes === "ticket" && has("ticket")) out.ticket = "It changes the game only through a ticket: without this tool it can fix nothing.";
  for (const tool of role.free ?? []) if (has(tool)) out[tool] = "Its own words to a player: without this tool it cannot write to the player it is helping.";
  return out;
}

/** The tool names a row lists. Anything that is not a JSON list of names reads as none. */
export function rowNames(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const v: unknown = JSON.parse(value);
    return Array.isArray(v) ? [...new Set(v.filter((n): n is string => typeof n === "string" && n.length > 0 && n.length <= 60))] : [];
  } catch {
    return [];
  }
}

/**
 * The tools of this role that are switched off, of the names its row lists, in the order of the role's own list.
 * A name the role does not hold is ignored (a tool it lost in a later version, or a name written by hand), and so
 * is one that must stay. A role that holds every tool has none switched off: it is not offered the choice.
 */
export function toolsOff(role: Pick<Role, "tools" | "changes" | "free">, listed: readonly string[]): string[] {
  if (role.tools === "all" || !listed.length) return [];
  const stays = mustStay(role);
  return role.tools.filter((t) => listed.includes(t) && !(t in stays));
}

/**
 * The tool names a mode's row holds off now, read from the store's setting rows: its row under the Custom profile,
 * and nothing under any other. The rows are kept under Official, Relaxed and Developer, where every agent has its
 * role's whole list, so that going back to Custom restores the choice.
 */
export function namesHeld(saved: Readonly<Record<string, SettingRow>>, config: RulesetConfig, mode: string): string[] {
  return rulesetFrom(saved, config).ruleset === "custom" ? rowNames(saved[toolsOffKey(mode)]?.value) : [];
}

/** What a call to a tool that is switched off answers. Refused before the approval policy: it is never parked. */
export const switchedOffRefusal = (tool: string): string => `the tool ${tool} is switched off for this agent on this server (Rules). Nothing was done, and it is not kept for approval`;

/**
 * What a call answers while the choices cannot be read (the store is away). The strictest stands, as for a policy
 * that cannot be read: nothing runs on a guess of which tools a person took away.
 */
export const TOOLS_UNREAD_REFUSAL = "which of this agent's tools are switched off cannot be read now (the store does not answer), so nothing was done, and it is not kept for approval. Try again in a moment";

/** What a person asked to save for an agent's tools cannot be saved; `status` is the HTTP status the page gets. */
export class AgentToolsProblem extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 = 400,
  ) {
    super(message);
  }
}

/** A change a person asked for: the tools to switch back on, and the tools to switch off. */
export interface ToolsChange {
  on?: unknown;
  off?: unknown;
}

/** What saving a change writes, and what it leaves. */
export interface ToolsPlan {
  mode: string;
  /** The tools that are off after it, in the order of the role's list. */
  off: string[];
  /** The row's new value; undefined takes the row away (nothing is off). */
  write: string | undefined;
  /** The tools it gives back: a change that gives any back asks for the password again. */
  switchedOn: string[];
  switchedOff: string[];
}

const TOOLS_MAX = 200;

function names(value: unknown, what: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > TOOLS_MAX || value.some((n) => typeof n !== "string")) throw new AgentToolsProblem(`${what} is a list of tool names, such as ["grant"].`);
  return [...new Set((value as string[]).map((n) => n.trim()))];
}

/**
 * Check a change against a role and the names its row lists now, and say what it writes. Throws
 * AgentToolsProblem with a sentence a person can act on.
 *
 * - A name that is not one of the role's tools is refused, for `on` and for `off` alike: nothing here gives a tool.
 * - A tool that must stay is not switched off.
 * - The row is written whole and clean: a name the role no longer holds is dropped from it.
 *
 * `title`: the agent as the pages name it, for the sentences.
 */
export function planTools(role: Role, listed: readonly string[], change: ToolsChange, title: string = role.title): ToolsPlan {
  if (role.tools === "all") throw new AgentToolsProblem(`${title} holds every tool of this server, so its tools are not chosen one by one: what it may change is the ruleset's switch for the Developer key.`);
  const on = names(change.on, "on");
  const off = names(change.off, "off");
  const held = role.tools;
  const outside = [...on, ...off].filter((n) => !held.includes(n));
  if (outside.length) throw new AgentToolsProblem(`${outside.map((n) => n.slice(0, 60)).join(", ")} ${outside.length === 1 ? "is" : "are"} not among the tools of ${title}: a tool outside an agent's role is never given here, and there is nothing of it to switch off. Its tools are ${held.join(", ")}.`);
  const both = on.filter((n) => off.includes(n));
  if (both.length) throw new AgentToolsProblem(`${both.join(", ")} cannot be switched on and off in one change.`);
  const stays = mustStay(role);
  const locked = off.find((n) => n in stays);
  if (locked !== undefined) throw new AgentToolsProblem(`${locked} cannot be switched off for ${title}. ${stays[locked]}`);
  const before = toolsOff(role, listed);
  const after = held.filter((t) => (before.includes(t) || off.includes(t)) && !on.includes(t));
  const switchedOn = before.filter((t) => !after.includes(t));
  const switchedOff = after.filter((t) => !before.includes(t));
  if (!switchedOn.length && !switchedOff.length) throw new AgentToolsProblem(`Nothing to change: ${on.length || off.length ? "the tools named are as asked already" : "name the tools to switch on or off"}.`);
  return { mode: role.name, off: after, write: after.length ? JSON.stringify(after) : undefined, switchedOn, switchedOff };
}

/** The longest line a tool has in an agent's list. */
export const ABOUT_MAX = 160;

/**
 * One line about a tool for an agent's list, from the description its agents read: the first sentence of its first
 * line, without the "Read-only." some start with (the list has a heading for reads), cut at a word when it is long.
 */
export function aboutLine(description: string): string {
  const line = (description.split("\n")[0] ?? "").trim().replace(/^Read-only\.\s*/i, "");
  let sentence = /^.+?[.!?](?=\s+[A-Z(]|$)/.exec(line)?.[0] ?? line;
  // a line that leads into a list ("… you wrote. how:", "…, in one call:") ends where its last whole sentence does
  if (sentence.endsWith(":")) {
    const whole = /^.*[.!?](?=\s)/.exec(sentence)?.[0];
    sentence = whole ?? `${sentence.slice(0, -1)}.`;
  }
  if (sentence.length <= ABOUT_MAX) return sentence;
  const cut = sentence.slice(0, ABOUT_MAX);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), ABOUT_MAX - 30)).replace(/[\s,;:(]+$/, "")}…`;
}

/** "14 of 16 tools": how many of a role's tools an agent has now. */
export function countWords(total: number, off: number): string {
  return `${total - off} of ${total} ${total === 1 ? "tool" : "tools"}`;
}

/**
 * One line for the activity log and the page's notice: what a change switched, and what the agent has now.
 * `total`: how many of the role's tools this server has; `off`: how many of those are off after the change.
 */
export function toolsLine(title: string, plan: Pick<ToolsPlan, "switchedOn" | "switchedOff">, total: number, off: number): string {
  const parts = [plan.switchedOff.length ? `switched off ${plan.switchedOff.join(", ")}` : "", plan.switchedOn.length ? `switched on ${plan.switchedOn.join(", ")}` : ""].filter(Boolean);
  return `${title}: ${parts.join("; ")}. It has ${countWords(total, off)}`;
}
