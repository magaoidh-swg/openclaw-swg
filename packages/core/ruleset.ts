/**
 * The ruleset of the server (issue #322, docs/proposals/rulesets-and-agents.md section 4): what this
 * server allows at all, for everyone. One choice, Official, Relaxed or Custom, and under Custom one
 * value for each switch. Official gives nobody what they did not earn, the people who run the server
 * included; Relaxed lets anyone ask for anything; Custom sets each switch.
 *
 * Pure: no I/O, no clock. The rows it reads are the store's `setting` rows `ruleset` and
 * `ruleset.<switch>` (ruleset-now.ts reads and writes them); the places that hold each boundary ask
 * this module what a switch says, and write the sentence it gives when they refuse. Nothing here is
 * a sentence in a prompt.
 */

/** The three rulesets. */
export const RULESETS = ["official", "relaxed", "custom"] as const;
export type Ruleset = (typeof RULESETS)[number];

/** The ruleset and the switches as a person reads them. */
export const RULESET_WORDS: Record<Ruleset, { label: string; means: string }> = {
  official: {
    label: "Official",
    means: "Nobody gets what they did not earn, the people who run the server included. Agents give only what the game's own systems pay for something done, a grant by hand waits like an agent's, and nobody may ask an agent for things for themselves.",
  },
  relaxed: {
    label: "Relaxed",
    means: "Anyone may ask for anything for themselves. This application still holds the reward table's caps, the budgets, and the rule that an agent asked by a player acts on that player only.",
  },
  custom: {
    label: "Custom",
    means: "Each switch below is chosen one by one.",
  },
};

/** One value of a switch: what it is called and what it means for this server. */
export interface SwitchValue {
  value: string;
  label: string;
  means: string;
}

/** One rule of a ruleset. */
export interface SwitchDef {
  /** The key: the setting row is `ruleset.<id>`. */
  id: string;
  /** Its title on the Rules page. */
  title: string;
  /** What it does, in one sentence. */
  what: string;
  /** Its values, strictest first: a change to a value further down this list loosens the server. */
  values: readonly SwitchValue[];
  /** What a person sees when the service refuses because of it. */
  refuses: string;
  /** Where the service holds it, for the reader of the Rules page. */
  heldWhere: string;
  /**
   * The service holds it in this version. False: it is saved and shown, and the service holds it
   * once the part named in `heldWhere` is built.
   */
  held: boolean;
}

/** The switches, in the order the Rules page shows them. */
export const SWITCHES = [
  {
    id: "sandbox",
    title: "Who may use the Sandbox",
    what: "The Sandbox does what the one who asks asks, for them: move me, heal me, give me. This is the widest a name bound to it may be; a name's own setting may be narrower.",
    values: [
      { value: "nobody", label: "Nobody", means: "No name answers for the Sandbox. A tell to one is refused and its sender is told why." },
      { value: "team", label: "The team", means: "A Sandbox name may answer the game's admins, or the characters it lists, and nobody else." },
      { value: "everyone", label: "Everyone", means: "A Sandbox name may answer every player: any player may ask it for things for themselves, inside the caps and the budgets." },
    ],
    refuses: "The player, once in ten minutes: \"GM is not available on this server: its rules let nobody ask for things for themselves.\" The Tells page: refused, reason ruleset.",
    heldWhere: "Where a player's tell is sent to a name, and where a name is saved.",
    held: true,
  },
  {
    id: "askedGifts",
    title: "Gifts given because someone asked",
    what: "Whether an agent answering a player may give credits, items, experience or skills because it was asked, outside a ticket's approved plan.",
    values: [
      { value: "never", label: "Never", means: "An agent in a player's turn gives nothing because it was asked: what a player has comes from what they do." },
      { value: "yes", label: "Yes", means: "An agent may give what it is asked for, inside the reward table and the budgets; over them it waits for a person." },
    ],
    refuses: "The agent's tool result: \"this server's ruleset gives nothing because it was asked: credits, items, experience and skills come from what a player does.\" Refused, not kept for approval.",
    heldWhere: "On every call of an agent, before anything waits for approval.",
    held: true,
  },
  {
    id: "byHand",
    title: "A person's grant",
    what: "Whether a grant a person makes on the Tools page, or a program with the Developer key, is held like an agent's.",
    values: [
      { value: "held", label: "Held like an agent's", means: "A grant by hand to a character who is not on the test list waits on the Approvals page and is held to the reward table and the budgets; over them it is refused." },
      { value: "free", label: "Free", means: "A person's own grant goes through at once, also over the table and the budgets, and is recorded with the reasons." },
    ],
    refuses: "The Tools page: \"waiting for approval: under this ruleset a grant by hand to a character who is not on the test list waits like an agent's, and is held to the reward table for their level.\"",
    heldWhere: "Where every gift is held to the reward table and the budgets.",
    held: true,
  },
  {
    id: "adminLevel",
    title: "Names for the team alone",
    what: "Whether a name in game may answer the game's admins (the team) and nobody else, a way to an agent that players do not have.",
    values: [
      { value: "no", label: "Not allowed", means: "Every name of Support and the Game Master is for everyone: the team's characters are treated as any player's." },
      { value: "yes", label: "Allowed", means: "A name may answer the game's admins only, or the characters it lists." },
    ],
    refuses: "The page where names are set: \"Under this ruleset every name is for everyone: a name for the team would give the team a way players do not have.\" A tell to such a name kept from before: refused, reason ruleset.",
    heldWhere: "Where a name is saved and where a tell is sent to it.",
    held: true,
  },
  {
    id: "agentGives",
    title: "What an agent may give",
    what: "What an agent may give a character at all.",
    values: [
      { value: "earned", label: "Only what was earned", means: "What the game's own systems pay for something done: a quest's own reward, an arc's payout, an event's token, the one quest item of a ticket's plan." },
      { value: "anything", label: "Anything its tools give", means: "Held to the reward table and the budgets, like every gift." },
    ],
    refuses: "The agent's tool result: \"this server's ruleset gives only what was earned: credits, items, experience and skills come from what a player does.\"",
    heldWhere: "Where every gift is held to the reward table and the budgets.",
    held: true,
  },
  {
    id: "code",
    title: "What the Developer key may change",
    what: "What a program connected with the Developer key may change: code in the game, the database and the console included.",
    values: [
      { value: "test", label: "Test characters only", means: "A change that names a character must name one on the test list. Code, a database write or a console command names nobody, so it waits for a person; \"nothing waits\" counts as \"risky actions wait\"." },
      { value: "on", label: "Everything", means: "The Developer key may do everything its approval policy lets through." },
    ],
    refuses: "The coding agent's tool result: \"this server's ruleset lets a Developer key change test characters only\", or \"waiting for approval\".",
    heldWhere: "On every call, and in the Developer key's approval policy.",
    held: true,
  },
  {
    id: "rehearsals",
    title: "Rehearsing a draft in game",
    what: "Whether a draft story may be played in game for a team or test character, with nothing paid and nothing kept.",
    values: [
      { value: "off", label: "Off", means: "No draft is rehearsed in game." },
      { value: "on", label: "On", means: "A draft may be rehearsed for one character of the team or on the test list." },
    ],
    refuses: "No button on a draft's page; a call says \"rehearsals are off under this ruleset\".",
    heldWhere: "Where a rehearsal is started or steered. Ending one is always allowed.",
    held: true,
  },
  {
    id: "testList",
    title: "Who may be put on the test list",
    what: "A test character is exempt from these rules, so adding one is itself a rule.",
    values: [
      { value: "held", label: "Held", means: "Adding a test character asks for the web application's password again (an open one refuses it; one declared private does not ask), and is recorded for the audit report." },
      { value: "free", label: "As any setting", means: "The test list is changed like any other setting." },
    ],
    refuses: "\"Under this ruleset a test character is exempt from every rule: adding one asks for the password again (unless the web application is declared private) and is recorded.\"",
    heldWhere: "Where the test list is saved.",
    held: true,
  },
] as const satisfies readonly SwitchDef[];

export type SwitchId = (typeof SWITCHES)[number]["id"];
export type Switches = { [K in (typeof SWITCHES)[number] as K["id"]]: K["values"][number]["value"] };

export const SWITCH_IDS: readonly SwitchId[] = SWITCHES.map((s) => s.id);

/** What Official sets. */
export const OFFICIAL: Switches = { sandbox: "nobody", askedGifts: "never", byHand: "held", adminLevel: "no", agentGives: "earned", code: "test", rehearsals: "off", testList: "held" };
/** What Relaxed sets. */
export const RELAXED: Switches = { sandbox: "everyone", askedGifts: "yes", byHand: "free", adminLevel: "yes", agentGives: "anything", code: "on", rehearsals: "on", testList: "free" };
/**
 * How a server behaved before rulesets: the Sandbox (the staff mode) for the team, gifts when asked,
 * a person's grant free, the admin level counts, everything an agent's tools give, code on,
 * rehearsals off (there were none), the test list as any setting. A running server is upgraded to
 * Custom with these (store migration 35), never to Official or Relaxed by itself.
 */
export const AS_BEFORE: Switches = { sandbox: "team", askedGifts: "yes", byHand: "free", adminLevel: "yes", agentGives: "anything", code: "on", rehearsals: "off", testList: "free" };

export const PRESETS: Record<Exclude<Ruleset, "custom">, Switches> = { official: OFFICIAL, relaxed: RELAXED };

/** The setting row of the ruleset, and of each switch under Custom. */
export const RULESET_KEY = "ruleset";
export const switchKey = (id: SwitchId): string => `${RULESET_KEY}.${id}`;

/** Who saved the rows a running server's upgrade wrote. */
export const UPGRADE_BY = "upgrade";

export const isRuleset = (v: unknown): v is Ruleset => typeof v === "string" && (RULESETS as readonly string[]).includes(v);

const def = (id: SwitchId): SwitchDef => SWITCHES.find((s) => s.id === id) as SwitchDef;

export const isSwitchValue = (id: SwitchId, v: unknown): boolean => typeof v === "string" && def(id).values.some((x) => x.value === v);

/** How loose a value is: 0 for the strictest. */
const looseness = (id: SwitchId, v: string): number => def(id).values.findIndex((x) => x.value === v);

/** The configuration's ruleset: the fallback until a person saves one, and the way an open deployment sets it. */
export interface RulesetConfig {
  /** `SWG_MCP_RULESET`, or `ruleset` in the settings file. */
  ruleset?: Ruleset;
  /** Under Custom, `rules` in the settings file: a value for each switch; a switch left out is Official's. */
  rules?: Partial<Record<SwitchId, string>>;
}

/** The ruleset as it stands now, and where it came from. */
export interface RulesetNow {
  ruleset: Ruleset;
  switches: Switches;
  /** `saved`: a person (or the upgrade) saved it; `configuration`: the settings; `unset`: nothing yet, read as Official. */
  from: "saved" | "configuration" | "unset";
  by?: string;
  at?: string;
  /** What the configuration says, when it says something: shown beside what was saved. */
  configured?: Ruleset;
}

/** A setting row, as the store keeps it. */
export interface SettingRow {
  value: string;
  by: string;
  updated: string;
}

/** The switches of a Custom ruleset: each given value, else Official's. */
function customOf(given: (id: SwitchId) => unknown): Switches {
  const out = { ...OFFICIAL } as Record<SwitchId, string>;
  for (const id of SWITCH_IDS) {
    const v = given(id);
    if (isSwitchValue(id, v)) out[id] = v as string;
  }
  return out as Switches;
}

/** Read the configuration's `ruleset` and `rules`: anything that is not one of them is left out. */
export function rulesetConfig(ruleset: unknown, rules: unknown): RulesetConfig {
  const out: RulesetConfig = {};
  const r = typeof ruleset === "string" ? ruleset.trim().toLowerCase() : undefined;
  if (isRuleset(r)) out.ruleset = r;
  if (typeof rules === "object" && rules !== null && !Array.isArray(rules)) {
    const given: Partial<Record<SwitchId, string>> = {};
    for (const id of SWITCH_IDS) {
      const v = (rules as Record<string, unknown>)[id];
      if (isSwitchValue(id, v)) given[id] = v as string;
    }
    if (Object.keys(given).length) out.rules = given;
  }
  return out;
}

/**
 * The ruleset as it stands: what was saved (by a person, or by a running server's upgrade), else
 * the configuration's, else Official: nothing chosen reads as the strictest.
 */
export function rulesetFrom(saved: Readonly<Record<string, SettingRow>>, config: RulesetConfig = {}): RulesetNow {
  const configured = config.ruleset ? { configured: config.ruleset } : {};
  const row = saved[RULESET_KEY];
  if (row && isRuleset(row.value)) {
    const ruleset = row.value;
    const switches = ruleset === "custom" ? customOf((id) => saved[switchKey(id)]?.value) : PRESETS[ruleset];
    return { ruleset, switches, from: "saved", by: row.by, at: row.updated, ...configured };
  }
  if (config.ruleset) {
    const switches = config.ruleset === "custom" ? customOf((id) => config.rules?.[id]) : PRESETS[config.ruleset];
    return { ruleset: config.ruleset, switches, from: "configuration", ...configured };
  }
  return { ruleset: "official", switches: OFFICIAL, from: "unset" };
}

/** The switches that a change from `before` to `after` loosens: toward Relaxed's value. */
export function loosened(before: Switches, after: Switches): SwitchId[] {
  return SWITCH_IDS.filter((id) => looseness(id, after[id]) > looseness(id, before[id]));
}

/** What a person asked to save for the ruleset cannot be saved; `status` is the HTTP status the page gets. */
export class RulesetProblem extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 = 400,
  ) {
    super(message);
  }
}

/** A change a person asked for: a ruleset (null: back to the configuration), and under Custom some switches. */
export interface RulesetChange {
  ruleset?: unknown;
  switches?: unknown;
}

/** What saving a change writes, and the ruleset it leaves. */
export interface RulesetPlan {
  writes: Array<[key: string, value: string | undefined]>;
  after: Switches;
  ruleset: Ruleset;
  /** The switches the change loosens: a change that loosens any asks for the password again. */
  loosens: SwitchId[];
  /** Back to the configuration: never asked, as a mode's policy taken back is not (#277). */
  cleared: boolean;
}

/**
 * Check a change against the ruleset as it stands, and say what it writes. Throws RulesetProblem
 * with a sentence a person can act on.
 *
 * - `ruleset: null`: every row is taken away, and the configuration's ruleset (or Official) stands.
 * - Official or Relaxed: the row says so, and Custom's switch rows are taken away.
 * - Custom from another ruleset: every switch starts from the ruleset it was made from, and the
 *   switches given change some of them.
 * - Switches alone: only under Custom.
 */
export function planRuleset(now: RulesetNow, change: RulesetChange, config: RulesetConfig = {}): RulesetPlan {
  const asked = change.ruleset;
  const switchesGiven = change.switches !== undefined && change.switches !== null;
  if (asked === null) {
    if (switchesGiven) throw new RulesetProblem("Give either the ruleset or its switches, not both, when you go back to the configuration's.");
    const after = rulesetFrom({}, config);
    return { writes: [[RULESET_KEY, undefined], ...SWITCH_IDS.map((id): [string, undefined] => [switchKey(id), undefined])], after: after.switches, ruleset: after.ruleset, loosens: loosened(now.switches, after.switches), cleared: true };
  }
  if (asked !== undefined && !isRuleset(asked)) throw new RulesetProblem(`The ruleset is one of ${RULESETS.join(", ")}.`);
  const ruleset: Ruleset = asked ?? now.ruleset;
  let given: Partial<Record<SwitchId, string>> = {};
  if (switchesGiven) {
    if (typeof change.switches !== "object" || Array.isArray(change.switches)) throw new RulesetProblem("The switches are a value for each switch, by its name.");
    if (ruleset !== "custom") throw new RulesetProblem(`Switches are chosen one by one under Custom only: ${RULESET_WORDS[ruleset].label} sets every one of them. Choose Custom first.`);
    for (const [id, v] of Object.entries(change.switches as Record<string, unknown>)) {
      if (!(SWITCH_IDS as readonly string[]).includes(id)) throw new RulesetProblem(`There is no switch ${id.slice(0, 40)}: the switches are ${SWITCH_IDS.join(", ")}.`);
      const sw = def(id as SwitchId);
      if (!isSwitchValue(sw.id as SwitchId, v)) throw new RulesetProblem(`${sw.title} is one of ${sw.values.map((x) => x.value).join(", ")}.`);
      given[sw.id as SwitchId] = v as string;
    }
  }
  if (ruleset !== "custom") {
    const after = PRESETS[ruleset];
    return { writes: [[RULESET_KEY, ruleset], ...SWITCH_IDS.map((id): [string, undefined] => [switchKey(id), undefined])], after, ruleset, loosens: loosened(now.switches, after), cleared: false };
  }
  if (now.ruleset !== "custom" || now.from !== "saved") given = { ...now.switches, ...given };
  if (!Object.keys(given).length && now.ruleset === "custom" && now.from === "saved") throw new RulesetProblem("Nothing to save: the ruleset is Custom already. Give the switches to change.");
  const after = { ...now.switches, ...given } as Switches;
  const writes: Array<[string, string | undefined]> = [];
  if (now.ruleset !== "custom" || now.from !== "saved") writes.push([RULESET_KEY, "custom"]);
  for (const id of SWITCH_IDS) if (given[id] !== undefined) writes.push([switchKey(id), given[id]]);
  return { writes, after, ruleset, loosens: loosened(now.switches, after), cleared: false };
}

/** A switch's value in words: "The team". */
export function valueWords(id: SwitchId, value: string): SwitchValue {
  return def(id).values.find((v) => v.value === value) ?? { value, label: value, means: "" };
}

/** One line for the activity log and the page's notice: what a change set. */
export function changeLine(before: RulesetNow, plan: RulesetPlan): string {
  const name = RULESET_WORDS[plan.ruleset].label;
  if (plan.cleared) return `the ruleset saved here was taken away: the configuration's stands, ${name}`;
  const changed = SWITCH_IDS.filter((id) => before.switches[id] !== plan.after[id]).map((id) => `${def(id).title}: ${valueWords(id, plan.after[id]).label}`);
  const head = before.ruleset === plan.ruleset && before.from === "saved" ? `the ruleset stays ${name}` : `the ruleset is ${name}`;
  return changed.length ? `${head}; ${changed.join("; ")}` : head;
}

/** A ruleset's name, for a refusal: "this server's ruleset (Official)". */
export const rulesetNamed = (now: Pick<RulesetNow, "ruleset">): string => `this server's ruleset (${RULESET_WORDS[now.ruleset].label})`;
