/**
 * The settings of the modes that a person changes on the Agents page: each role's approval policy,
 * the pause of what a mode may do alone, and the list of test characters. They are kept in the
 * store (table `setting`), so they survive a restart; until something is saved, the settings
 * file's value stands, and after it the role's built-in one. They are read from the store for
 * every call, so what is saved holds from the next call on, in every process that shares the
 * store. The same for every driver: each passes its own modes (roles.ts, `RoleBook`).
 */
import { APPROVAL_HOURS_DEFAULT, APPROVAL_POLICIES, type ApprovalPolicy } from "./approvals.js";
import { decide, pausedKey, pauseOf, pauseValue, usedOf, type AutonomyDecision } from "./autonomy.js";
import { dayStart } from "./budget.js";
import { namesIn, roleIn, tokenVariable, type Role, type RoleBook, type RoleContext } from "./roles.js";
import { sharedStore, type Agent, type Store, type StoredSetting } from "./store.js";
import { rulesetNow, type RulesetSettings } from "./ruleset-now.js";
import { namesHeld, toolsMode, toolsOff } from "./agent-tools.js";
import { toolsOffNow } from "./agent-tools-now.js";
import { ModeProblem, type WebMode } from "../web/api.js";

/** What the modes' settings read of a driver's settings. */
export interface ModeSettings {
  /** Each role's policy from the settings file, and `default` for every role. */
  approvalPolicy: Record<string, ApprovalPolicy>;
  testCharacters: string[];
  protectedCharacters: string[];
  databaseUrl?: string;
  storyFile?: string;
  /** The configuration's ruleset (packages/core/ruleset.ts). */
  ruleset?: RulesetSettings["ruleset"];
  rules?: RulesetSettings["rules"];
}

const policyKey = (role: string) => `mode.policy.${role}`;
const TEST_KEY = "mode.testCharacters";
/** A character's first name, as the settings file takes it. */
const CHARACTER = /^[A-Za-z][A-Za-z'-]{0,39}$/;
export const TEST_CHARACTERS_MAX = 50;

export const isPolicy = (v: unknown): v is ApprovalPolicy => typeof v === "string" && (APPROVAL_POLICIES as readonly string[]).includes(v);
/** A waiting approval lasts from a few minutes to a month. */
export const isHours = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0.1 && v <= 24 * 31;

/** A setting given for every role, or for each role by its name (`default` for the rest), as the settings file has it. */
export function perRole<T>(value: unknown, valid: (v: unknown) => v is T, fallback?: T): Record<string, T> {
  const out: Record<string, T> = fallback === undefined ? {} : { default: fallback };
  if (valid(value)) out.default = value;
  else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    for (const [role, v] of Object.entries(value)) if (/^[a-z]{1,20}$/.test(role) && valid(v)) out[role] = v;
  }
  return out;
}

/** How long a role's approval waits: its own entry (under its name or one it had before), or the one for every role. */
export function hoursIn(book: Pick<RoleBook, "modes">, settings: { approvalHours: Record<string, number> }, role: string): number {
  for (const n of namesIn(book, role)) {
    const own = settings.approvalHours[n];
    if (own !== undefined) return own;
  }
  return settings.approvalHours.default ?? APPROVAL_HOURS_DEFAULT;
}

/** What the test list reads of a driver's settings. */
export type TestListSettings = { testCharacters?: readonly string[]; protectedCharacters: readonly string[]; databaseUrl?: string; storyFile?: string };

const store = (settings: Pick<ModeSettings, "databaseUrl" | "storyFile">): Promise<Store> => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);

/**
 * A role's policy and where it comes from: what a person saved, else the settings file (the
 * role's own entry, under its name or one it had before, else the file's `default`), else the
 * role's built-in policy.
 */
export function policyFrom(
  book: Pick<RoleBook, "modes">,
  settings: Pick<ModeSettings, "approvalPolicy">,
  name: string,
  saved: Record<string, StoredSetting> = {},
): { policy: ApprovalPolicy; from: WebMode["policyFrom"]; said?: ApprovalPolicy } {
  const found = policyGiven(book, settings, name, saved);
  const read = policyRead(book, name, found.policy);
  return read === found.policy ? found : { ...found, policy: read, said: found.policy };
}

/**
 * The policy a mode is held to for one that was saved or set in the settings file. Only the
 * modes that may ask nobody (the developer and QA) do: for any other mode `none` is read as
 * `autonomous` when the mode has a list of what it may do alone, else as `risky`, so the held
 * reasons (the economy, the protected characters, the whole server) always wait for a person
 * (principle 6). `autonomous` for a mode without a list is read as `risky`.
 */
export function policyRead(book: Pick<RoleBook, "modes">, name: string, policy: ApprovalPolicy): ApprovalPolicy {
  const role = roleIn(book, name);
  if (!role) return policy;
  if (policy === "none" && !role.mayAskNobody) return role.autonomy && !role.autonomy.chosenOnly ? "autonomous" : "risky";
  if (policy === "autonomous" && !role.autonomy) return "risky";
  return policy;
}

/**
 * Would saving this policy for a mode let it act with nobody asked: `none` or `autonomous` as the
 * mode is held to it? Such a change asks for the web application's password again (#277); an open
 * deployment cannot make it from a page. `null` (the page's choice taken back, so that the settings
 * file's or the built-in policy holds) is never asked: it returns to what the person who runs the
 * service configured, which is also the way an open deployment sets one of these.
 */
export function loosens(book: Pick<RoleBook, "modes">, name: string, policy: unknown): boolean {
  if (!isPolicy(policy) || !roleIn(book, name)) return false;
  const read = policyRead(book, name, policy);
  return read === "none" || read === "autonomous";
}

/** The policies a person may choose for a mode on the Agents page. */
export function policiesOffered(role: Role): ApprovalPolicy[] {
  return APPROVAL_POLICIES.filter((p) => (p === "none" ? role.mayAskNobody === true : p === "autonomous" ? role.autonomy !== undefined : true));
}

/**
 * May this call of a mode at `autonomous` pass its risky reasons with nobody asked? Read from the
 * store now: the pause, and the calls of the mode that ran without asking today.
 */
export async function autonomyNow(book: Pick<RoleBook, "modes">, settings: ModeSettings, name: string, tool: string, args: Record<string, unknown>, nowMs: number): Promise<AutonomyDecision> {
  const role = roleIn(book, name);
  if (!role?.autonomy) return decide({ mode: name, rows: [], tool, args });
  const s = await store(settings);
  const rows = await s.approvals({ role: role.name, unasked: true, since: dayStart(nowMs), limit: 500 });
  return decide({ mode: role.name, autonomy: role.autonomy, pause: pauseOf(await s.settings(), role.name), rows, tool, args });
}

function policyGiven(book: Pick<RoleBook, "modes">, settings: Pick<ModeSettings, "approvalPolicy">, name: string, saved: Record<string, StoredSetting>): { policy: ApprovalPolicy; from: WebMode["policyFrom"] } {
  const role = roleIn(book, name);
  const names = role ? [role.name, ...(role.was ?? [])] : [name];
  const kept = saved[policyKey(role?.name ?? name)]?.value;
  if (isPolicy(kept)) return { policy: kept, from: "saved" };
  for (const n of names) {
    const own = settings.approvalPolicy[n];
    if (own) return { policy: own, from: "file" };
  }
  if (settings.approvalPolicy.default) return { policy: settings.approvalPolicy.default, from: "file" };
  return { policy: role?.policy ?? "risky", from: "built in" };
}

/**
 * A role's policy as it stands now. When the store cannot be read, the strictest stands: nothing
 * that changes something runs on a guess.
 */
export async function policyNow(book: Pick<RoleBook, "modes">, settings: ModeSettings, role: string): Promise<ApprovalPolicy> {
  try {
    return policyFrom(book, settings, role, await (await store(settings)).settings()).policy;
  } catch {
    return "all";
  }
}

function savedNames(saved: Record<string, StoredSetting>): string[] | undefined {
  const raw = saved[TEST_KEY]?.value;
  if (raw === undefined) return undefined;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((n): n is string => typeof n === "string" && CHARACTER.test(n)) : undefined;
  } catch {
    return undefined;
  }
}

/** A protected character is never a test character, whatever a list says. */
const unprotected = (settings: Pick<TestListSettings, "protectedCharacters">, names: readonly string[]) => names.filter((n) => !settings.protectedCharacters.some((p) => p.toLowerCase() === n.toLowerCase()));

/** The test characters as they stand now: what was saved, else the settings file's list. When the store cannot be read: none. */
export async function testCharactersNow(settings: TestListSettings): Promise<string[]> {
  try {
    return unprotected(settings, savedNames(await (await store(settings)).settings()) ?? settings.testCharacters ?? []);
  } catch {
    return [];
  }
}

/**
 * What saving this test list would add and take away, and whether the ruleset holds the list (#323): under
 * "held", adding a test character asks for the password again. `next` is what a person sent: the whole list, or
 * null for the settings file's. Undefined when it does not change the list.
 */
export async function testListChange(settings: ModeSettings, next: unknown): Promise<{ added: string[]; removed: string[]; held: boolean } | undefined> {
  const after = next === null ? unprotected(settings, settings.testCharacters) : Array.isArray(next) ? next.map((n) => (typeof n === "string" ? n.trim() : "")).filter((n) => CHARACTER.test(n)) : undefined;
  if (!after) return undefined;
  const now = await testCharactersNow(settings);
  const has = (list: readonly string[], n: string) => list.some((m) => m.toLowerCase() === n.toLowerCase());
  return { added: [...new Set(after.filter((n) => !has(now, n)))], removed: now.filter((n) => !has(after, n)), held: (await rulesetNow(settings)).switches.testList === "held" };
}

/** What the roles' limits ask of this server. */
export function roleContext(settings: ModeSettings, questItem?: RoleContext["questItem"], game: Pick<RoleContext, "mapPlaces" | "holds" | "templateClass" | "objectFitRefusal" | "team" | "callFacts" | "turnStory"> = {}): RoleContext {
  return { testCharacters: () => testCharactersNow(settings), rules: () => rulesetNow(settings), toolsOff: (mode) => toolsOffNow(settings, mode), questItem, ...game };
}

/**
 * Every mode as the Agents page shows it. `tokens`: the roles a token is set for in the server's
 * configuration, with the old name it was set under, if it was. `agents`: the agents made in the
 * web application; the ones that are not withdrawn are counted for their mode.
 */
export async function modesView(
  book: Pick<RoleBook, "modes">,
  settings: ModeSettings,
  tokens: Readonly<Record<string, { as?: string }>>,
  allTools: readonly string[],
  agents: readonly Agent[] = [],
  nowMs: number = Date.now(),
): Promise<WebMode[]> {
  const s = await store(settings);
  const saved = await s.settings();
  const test = savedNames(saved);
  const config = { ...(settings.ruleset ? { ruleset: settings.ruleset } : {}), ...(settings.rules ? { rules: settings.rules } : {}) };
  const unasked = book.modes.some((r) => r.autonomy) ? await s.approvals({ unasked: true, since: dayStart(nowMs), limit: 500 }) : undefined;
  // the words-only part of another mode is on no page (#326): it is a setting of that mode's names
  return book.modes.filter((role) => !role.folded).map((role: Role) => {
    const { policy, from, said } = policyFrom(book, settings, role.name, saved);
    const kept = saved[policyKey(role.name)];
    const pause = pauseOf(saved, role.name);
    const today = role.autonomy ? (unasked ?? []).filter((a) => a.role === role.name) : [];
    return {
      name: role.name,
      title: role.title,
      ...(role.inside ? { inGame: true } : {}),
      summary: role.summary,
      purpose: role.purpose,
      tools: role.tools === "all" ? [...allTools] : [...role.tools],
      toolsOff: toolsOff(role, namesHeld(saved, config, toolsMode(role))),
      everyTool: role.tools === "all",
      only: Object.entries(role.only ?? {}).map(([tool, o]) => ({ tool, arg: o.arg, values: [...o.values] })),
      limits: role.limits.map((l) => ({ kind: l.kind, text: l.text })),
      acts: role.acts,
      actsText: role.actsText,
      policy,
      policyFrom: from,
      policyBuiltIn: role.policy,
      ...(said ? { policySaid: said } : {}),
      policies: policiesOffered(role),
      ...(role.autonomy
        ? {
            autonomy: {
              may: role.autonomy.may.map((m) => m.words),
              ...(role.autonomy.rules ? { rules: role.autonomy.rules } : {}),
              counts: role.autonomy.counts.map((c) => ({ words: c.words, perDay: c.perDay, used: usedOf(c, today) })),
              ...(pause ? { paused: pause } : {}),
            },
          }
        : {}),
      ...(from === "saved" && kept ? { policySavedBy: kept.by, policySavedAt: kept.updated } : {}),
      free: [...(role.free ?? [])],
      ...(role.changes === "ticket" ? { throughTickets: true } : {}),
      token: role.name in tokens,
      agents: agents.filter((a) => a.role === role.name && a.keyed && !a.revoked).length,
      ...(tokens[role.name]?.as ? { tokenAs: tokens[role.name]?.as } : {}),
      tokenVariable: tokenVariable(role.name),
      was: [...(role.was ?? [])],
      ...(role.acts === "test" ? { testCharacters: { names: unprotected(settings, test ?? settings.testCharacters), from: test ? ("saved" as const) : settings.testCharacters.length ? ("file" as const) : ("none" as const) } } : {}),
    };
  });
}

/**
 * Save what a person chose for one mode. `policy`: one of the policies, or null to go back to the
 * settings file's or the built-in one. `testCharacters` (the QA mode's): the whole list, or null
 * to go back to the settings file's.
 */
export async function saveMode(
  book: Pick<RoleBook, "modes">,
  settings: ModeSettings,
  name: string,
  change: { policy?: unknown; testCharacters?: unknown; paused?: unknown; why?: unknown },
  by: string,
  now: string,
): Promise<void> {
  const role = book.modes.find((r) => r.name === name);
  if (!role) throw new ModeProblem(`no mode ${name}`, 404);
  const writes: Array<[string, string | undefined]> = [];
  if (change.policy !== undefined) {
    if (change.policy !== null && !isPolicy(change.policy)) throw new ModeProblem(`policy must be one of ${APPROVAL_POLICIES.join(", ")}`);
    if (change.policy === "none" && !role.mayAskNobody) throw new ModeProblem(`the ${role.name} mode cannot ask nobody: what it gives over the reward table, a cap or a budget, anything for a protected character, and what reaches the whole server wait for a person. Only the developer and QA modes ask nobody. Choose ${policiesOffered(role).filter((p) => p !== "none").join(", ")}`);
    if (change.policy === "autonomous" && !role.autonomy) throw new ModeProblem(`the ${role.name} mode has no list of what it may do alone, so it cannot be autonomous. Choose ${policiesOffered(role).join(", ")}`);
    writes.push([policyKey(role.name), change.policy === null ? undefined : change.policy]);
  }
  if (change.testCharacters !== undefined) {
    if (role.acts !== "test") throw new ModeProblem(`the ${role.name} mode has no test characters: the list belongs to the qa mode`);
    if (change.testCharacters === null) writes.push([TEST_KEY, undefined]);
    else {
      if (!Array.isArray(change.testCharacters)) throw new ModeProblem("testCharacters must be a list of first names");
      const names = change.testCharacters.map((n) => (typeof n === "string" ? n.trim() : ""));
      const bad = names.find((n) => !CHARACTER.test(n));
      if (bad !== undefined) throw new ModeProblem(`"${bad}" is not a character's first name: letters, ' and - only`);
      const guarded = names.find((n) => unprotected(settings, [n]).length === 0);
      if (guarded !== undefined) throw new ModeProblem(`${guarded} is a protected character and cannot be a test character`);
      const unique = [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
      if (unique.length > TEST_CHARACTERS_MAX) throw new ModeProblem(`at most ${TEST_CHARACTERS_MAX} test characters`);
      writes.push([TEST_KEY, JSON.stringify(unique)]);
    }
  }
  if (change.paused !== undefined) {
    if (!role.autonomy) throw new ModeProblem(`the ${role.name} mode has no autonomy to pause`);
    if (typeof change.paused !== "boolean") throw new ModeProblem("paused must be true or false");
    if (change.why !== undefined && typeof change.why !== "string") throw new ModeProblem("why must be text");
    writes.push([pausedKey(role.name), change.paused ? pauseValue(typeof change.why === "string" && change.why.trim() ? change.why : "paused on the Agents page") : undefined]);
  }
  if (!writes.length) throw new ModeProblem("nothing to save: give policy, testCharacters or paused");
  const s = await store(settings);
  for (const [key, value] of writes) await s.setSetting(key, value, by, now);
}
