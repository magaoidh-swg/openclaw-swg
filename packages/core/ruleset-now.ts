/**
 * The ruleset as the store holds it (issue #322): read for every call that asks, saved by a person on
 * the Rules page, recorded in the activity log. The rules themselves are ruleset.ts; this file is
 * the store's side of them, the same for every driver.
 */
import { sharedStore, type Store } from "./store.js";
import {
  changeLine,
  OFFICIAL,
  planRuleset,
  RULESET_WORDS,
  RULESETS,
  rulesetFrom,
  SWITCHES,
  type RulesetChange,
  type RulesetConfig,
  type RulesetNow,
  type RulesetPlan,
  type SwitchId,
} from "./ruleset.js";

/** What the ruleset reads of a driver's settings. */
export interface RulesetSettings {
  /** `SWG_MCP_RULESET`, or `ruleset` in the settings file. */
  ruleset?: RulesetConfig["ruleset"];
  /** `rules` in the settings file: Custom's switches. */
  rules?: RulesetConfig["rules"];
  databaseUrl?: string;
  storyFile?: string;
}

const storeOf = (settings: RulesetSettings): Promise<Store> => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);

const configOf = (settings: RulesetSettings): RulesetConfig => ({ ...(settings.ruleset ? { ruleset: settings.ruleset } : {}), ...(settings.rules ? { rules: settings.rules } : {}) });

/** The ruleset as it stands now. When the store cannot be read, the strictest stands: Official. */
export async function rulesetNow(settings: RulesetSettings): Promise<RulesetNow> {
  try {
    return rulesetFrom(await (await storeOf(settings)).settings(), configOf(settings));
  } catch {
    return { ruleset: "official", switches: OFFICIAL, from: "unset" };
  }
}

/** The Rules page's view of the ruleset: every switch with its words, its value now, and what each ruleset sets. */
export interface WebRuleset {
  ruleset: RulesetNow["ruleset"];
  from: RulesetNow["from"];
  by?: string;
  at?: string;
  configured?: RulesetNow["ruleset"];
  /** What this server's driver says about the ruleset on it: on Core3, that the Sandbox is its only agent in game. */
  notes?: string[];
  rulesets: Array<{ id: RulesetNow["ruleset"]; label: string; means: string }>;
  switches: Array<{
    id: SwitchId;
    title: string;
    what: string;
    refuses: string;
    heldWhere: string;
    held: boolean;
    value: string;
    values: Array<{ value: string; label: string; means: string }>;
    official: string;
    relaxed: string;
  }>;
}

export function webRuleset(now: RulesetNow, notes: readonly string[] = []): WebRuleset {
  return {
    ...(notes.length ? { notes: [...notes] } : {}),
    ruleset: now.ruleset,
    from: now.from,
    ...(now.by ? { by: now.by } : {}),
    ...(now.at ? { at: now.at } : {}),
    ...(now.configured ? { configured: now.configured } : {}),
    rulesets: RULESETS.map((id) => ({ id, ...RULESET_WORDS[id] })),
    switches: SWITCHES.map((s) => ({
      id: s.id,
      title: s.title,
      what: s.what,
      refuses: s.refuses,
      heldWhere: s.heldWhere,
      held: s.held,
      value: now.switches[s.id],
      values: s.values.map((v) => ({ ...v })),
      official: s.values[0].value,
      relaxed: s.values[s.values.length - 1].value,
    })),
  };
}

/** The ruleset as the Rules page shows it. */
export const rulesetView = async (settings: RulesetSettings, notes: readonly string[] = []): Promise<WebRuleset> => webRuleset(await rulesetNow(settings), notes);

/** What a change would do, checked against the ruleset as it stands; throws RulesetProblem. */
export async function rulesetPlan(settings: RulesetSettings, change: RulesetChange): Promise<RulesetPlan> {
  return planRuleset(await rulesetNow(settings), change, configOf(settings));
}

/**
 * Save a person's change: the setting rows, with who and when, and one line in the activity log
 * (tool `ruleset`, client `web`). The password, when the change loosens the server, was asked
 * before this is called (packages/web/api.ts).
 */
export async function saveRuleset(settings: RulesetSettings, change: RulesetChange, by: string, now: string, notes: readonly string[] = []): Promise<{ view: WebRuleset; line: string }> {
  const before = await rulesetNow(settings);
  const plan = planRuleset(before, change, configOf(settings));
  const s = await storeOf(settings);
  for (const [key, value] of plan.writes) await s.setSetting(key, value, by, now);
  const line = changeLine(before, plan);
  await s.recordCall({ ts: now, role: by, client: "web", tool: "ruleset", args: JSON.stringify(change), result: line, isError: false, ms: 0 });
  return { view: await rulesetView(settings, notes), line };
}
