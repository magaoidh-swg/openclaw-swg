/**
 * An agent's tools as the store holds a person's choice of them (#427): read for every call and every list of
 * tools, saved on the Rules page, recorded in the activity log. The rules themselves are agent-tools.ts; this file
 * is the store's side of them, the same for every driver.
 */
import { DEFINED_AGENTS, shownDefinition } from "./agents.js";
import { aboutLine, AgentToolsProblem, groupOf, mustStay, namesHeld, planTools, rowNames, TOOL_GROUPS, toolsLine, toolsOff, toolsOffKey, type ToolGroup, type ToolsChange, type ToolsPlan } from "./agent-tools.js";
import type { Role, RoleBook } from "./roles.js";
import { RULESET_WORDS, rulesetFrom, type RulesetConfig } from "./ruleset.js";
import type { RulesetSettings } from "./ruleset-now.js";
import { sharedStore, type Store } from "./store.js";

const storeOf = (settings: RulesetSettings): Promise<Store> => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);
const configOf = (settings: RulesetSettings): RulesetConfig => ({ ...(settings.ruleset ? { ruleset: settings.ruleset } : {}), ...(settings.rules ? { rules: settings.rules } : {}) });

/**
 * The tool names switched off for a mode's agent now: its row under the Custom profile, nothing under any other.
 * One read of the store. It throws when the store cannot be read: the caller refuses the call (roles.ts).
 */
export async function toolsOffNow(settings: RulesetSettings, mode: string): Promise<string[]> {
  return namesHeld(await (await storeOf(settings)).settings(), configOf(settings), mode);
}

/**
 * The agents whose tools a person chooses: the product's own that a page lists (agents.ts), whose role names its
 * tools. Not the Developer, who holds every tool; not the words-only part of another mode, which follows that
 * mode's row; not the reviewer, which is a button and not an agent on a page.
 */
export function narrowed(book: Pick<RoleBook, "modes">): Role[] {
  return book.modes.filter((r) => r.tools !== "all" && !r.folded && !r.retired && DEFINED_AGENTS.some((d) => d.mode === r.name && !shownOf(book, d).hidden));
}

/** An agent's definition as this server shows it (#510): the Sandbox where there is no Game Master is Core3's Game Master. */
const shownOf = (book: Pick<RoleBook, "modes">, d: (typeof DEFINED_AGENTS)[number]) => shownDefinition(d, (mode) => book.modes.some((r) => r.name === mode));

/** An agent as the pages name it: the product's name for it (agents.ts: "Tester"), else its role's title. */
const agentTitle = (role: Pick<Role, "name" | "title">, book: Pick<RoleBook, "modes">): string => {
  const d = DEFINED_AGENTS.find((x) => x.mode === role.name);
  return (d ? shownOf(book, d).name : undefined) ?? role.title;
};

/** One tool of this server as a list of an agent's tools needs it. */
export interface ToolWords {
  name: string;
  label?: string;
  description: string;
}

/** The section "Agents' tools" of the Rules page: each agent with its tools under their headings. */
export interface WebAgentTools {
  /** Custom is this server's profile: the choices are held. Under any other they are kept, and not read. */
  held: boolean;
  /** The profile this server has now, as a person reads it: "Relaxed". */
  profile: string;
  /** How many tools the kept rows switch off, over every agent listed: what choosing Custom would take away. */
  kept: number;
  /** The headings that have a tool on this server, in the page's order. */
  groups: Array<{ id: ToolGroup; title: string }>;
  agents: Array<{
    mode: string;
    title: string;
    /** How many tools its role has, and how many of them its row switches off. */
    total: number;
    off: number;
    /** Who saved its row, and when. */
    by?: string;
    at?: string;
    tools: Array<{
      name: string;
      label?: string;
      /** One line about the tool: the first sentence of its description (`aboutLine`). */
      about: string;
      group: ToolGroup;
      on: boolean;
      /** It cannot be switched off, and why. */
      locked?: string;
      /** Of the tool, the values of one argument this agent may use. */
      only?: { arg: string; values: string[] };
    }>;
  }>;
  /** After a save: what it changed, in one line. */
  line?: string;
}

export function webAgentTools(book: RoleBook, saved: Awaited<ReturnType<Store["settings"]>>, config: RulesetConfig, tools: readonly ToolWords[]): WebAgentTools {
  const now = rulesetFrom(saved, config);
  const words = new Map(tools.map((t) => [t.name, t]));
  const agents = narrowed(book).map((role) => {
    const row = saved[toolsOffKey(role.name)];
    const off = toolsOff(role, rowNames(row?.value));
    const stays = mustStay(role);
    const mine = (role.tools as readonly string[]).filter((t) => words.has(t));
    return {
      mode: role.name,
      title: agentTitle(role, book),
      total: mine.length,
      off: off.filter((t) => mine.includes(t)).length,
      ...(row && off.length ? { by: row.by, at: row.updated } : {}),
      tools: mine.map((name) => {
        const only = role.only?.[name];
        const t = words.get(name);
        return {
          name,
          ...(t?.label ? { label: t.label } : {}),
          about: aboutLine(t?.description ?? ""),
          group: groupOf(book, name, role),
          on: !off.includes(name),
          ...(stays[name] ? { locked: stays[name] } : {}),
          ...(only ? { only: { arg: only.arg, values: [...only.values] } } : {}),
        };
      }),
    };
  });
  const used = new Set(agents.flatMap((a) => a.tools.map((t) => t.group)));
  return {
    held: now.ruleset === "custom",
    profile: RULESET_WORDS[now.ruleset].label,
    kept: agents.reduce((n, a) => n + a.off, 0),
    groups: TOOL_GROUPS.filter((g) => used.has(g.id)).map((g) => ({ ...g })),
    agents,
  };
}

/** The agents' tools as the Rules page shows them. `tools`: every tool this server has, with its words. */
export async function agentToolsView(book: RoleBook, settings: RulesetSettings, tools: readonly ToolWords[]): Promise<WebAgentTools> {
  return webAgentTools(book, await (await storeOf(settings)).settings(), configOf(settings), tools);
}

/**
 * What a change to one agent's tools would do, checked against the store as it stands; throws AgentToolsProblem.
 * Under any profile but Custom nothing is saved: the choice is Custom's, and the person is told to choose it first.
 */
export async function agentToolsPlan(book: RoleBook, settings: RulesetSettings, mode: string, change: ToolsChange): Promise<ToolsPlan> {
  const saved = await (await storeOf(settings)).settings();
  const role = narrowed(book).find((r) => r.name === mode);
  if (!role) throw new AgentToolsProblem(`This server has no agent ${mode.slice(0, 40)} whose tools are chosen one by one.`, 404);
  const now = rulesetFrom(saved, configOf(settings));
  if (now.ruleset !== "custom") throw new AgentToolsProblem(`An agent's tools are chosen one by one under Custom only: ${RULESET_WORDS[now.ruleset].label} gives every agent its whole list. Choose Custom first.`);
  return planTools(role, rowNames(saved[toolsOffKey(role.name)]?.value), change, agentTitle(role, book));
}

/**
 * The tools that are switched off now, by agent: what leaving Custom gives back. Empty under every other profile.
 * Choosing another profile while any is off loosens the server as switching each back on would (packages/web/api.ts).
 */
export async function toolsHeldOff(book: RoleBook, settings: RulesetSettings): Promise<Array<{ title: string; tools: string[] }>> {
  const saved = await (await storeOf(settings)).settings();
  const config = configOf(settings);
  return narrowed(book)
    .map((role) => ({ title: agentTitle(role, book), tools: toolsOff(role, namesHeld(saved, config, role.name)) }))
    .filter((a) => a.tools.length);
}

/**
 * Save a person's change to one agent's tools: its setting row, with who and when, and one line in the activity
 * log (tool `agent_tools`, client `web`). The password, when the change switches a tool back on, was asked before
 * this is called (packages/web/api.ts). It holds from the agent's next call, with no restart.
 */
export async function saveAgentTools(book: RoleBook, settings: RulesetSettings, mode: string, change: ToolsChange, by: string, now: string, tools: readonly ToolWords[]): Promise<{ view: WebAgentTools; line: string }> {
  const plan = await agentToolsPlan(book, settings, mode, change);
  const role = narrowed(book).find((r) => r.name === mode) as Role;
  const s = await storeOf(settings);
  await s.setSetting(toolsOffKey(role.name), plan.write, by, now);
  const view = await agentToolsView(book, settings, tools);
  const agent = view.agents.find((a) => a.mode === role.name);
  const line = toolsLine(agentTitle(role, book), plan, agent?.total ?? 0, agent?.off ?? 0);
  await s.recordCall({ ts: now, role: by, client: "web", tool: "agent_tools", args: JSON.stringify({ agent: role.name, ...(plan.switchedOff.length ? { off: plan.switchedOff } : {}), ...(plan.switchedOn.length ? { on: plan.switchedOn } : {}) }), result: line, isError: false, ms: 0 });
  return { view, line };
}
