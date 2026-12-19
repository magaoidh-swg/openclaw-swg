/**
 * Where a tell goes. A player writes to a name in game; the name is bound to one mode and says
 * who may use it. The decision is made here, from the names a person saved and from what the game
 * says about the sender, never from the tell's words (AGENTS.md, principles 1 and 3).
 *
 * Pure: no I/O, no clock. The intake that reads the inbox and asks the game is
 * drivers/swg-source/tells.ts.
 */
import { characterKey } from "./tells.js";
import { limitsOf, limitsProblem, type TurnLimits } from "./turns.js";
import { RULESET_WORDS, type RulesetNow } from "./ruleset.js";

/** Who may use a name: every player, the game's own admins, or the characters on its list. */
export const NAME_ACCESS = ["everyone", "staff", "list"] as const;
export type NameAccess = (typeof NAME_ACCESS)[number];

/** A name players can tell, as a person set it up. */
export interface TellName {
  /** The name as it is written in game. Two names that differ only in case are one name. */
  name: string;
  /** The mode (a role's name) a tell to this name would reach. */
  mode: string;
  access: NameAccess;
  /** For access `list`: the characters who may use it, lower case. */
  characters: string[];
  on: boolean;
  /** The line the name opens a conversation with, once a name answers. */
  greeting: string;
  /**
   * A person chose this name to be answered here: a routed tell becomes a turn of the runner
   * (packages/core/turns.ts). Every save sets it (`checkName`). False only for a name kept from a
   * version in which a name could be answered outside this application (issue #229): it answers
   * nothing, says nothing and wakes on no event until a person chooses its mode and saves it.
   */
  answers: boolean;
  /** The limits of its turns; the defaults where a person set none. */
  limits: TurnLimits;
  /**
   * For access `staff`: the lowest admin level the game must report for the sender (the AdminLevel
   * of the game's admin table, read by the bridge's `inspect`). 0: any account in the table.
   */
  level?: number;
  /**
   * Which of the game's events start a turn of this name (issue #264), by the kinds its driver offers
   * (drivers/core3/events.ts). None: events start nothing for it. The swg-source driver's events (#211) do not read it.
   */
  events?: string[];
  /**
   * What a player's tell to this name may start (#326): `stories` (its mode's whole role: quests, scenes, the
   * world) or `words` (a recap, a letter, what an item is called, the news: the mode's words-only role, the
   * narrator's tools of the swg-source driver). Unset: stories. Only a mode that has a words-only role takes words.
   */
  starts?: NameStarts;
  updated?: string;
  updatedBy?: string;
}

/** What a tell to a name may start (#326). */
export const NAME_STARTS = ["stories", "words"] as const;
export type NameStarts = (typeof NAME_STARTS)[number];

/**
 * The role a turn of this name runs as: its mode, or, for a name set to words only, the words-only role of its
 * mode (`words`: a mode's words-only role, the driver's). Undefined: the name is set to words only and its mode
 * has none, and nothing is run for it rather than its whole mode.
 */
export function turnMode(name: Pick<TellName, "mode" | "starts">, words: Readonly<Record<string, string>>): string | undefined {
  return name.starts === "words" ? words[name.mode] : name.mode;
}

export const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9'-]{1,39}$/;
export const CHARACTER_PATTERN = /^[A-Za-z][A-Za-z'-]{0,39}$/;
export const NAME_GREETING_MAX = 200;
export const NAME_CHARACTERS_MAX = 50;
/** Most names one server keeps. */
export const NAMES_MAX = 20;

/** Why a tell was not routed. */
export const TELL_REFUSALS = ["no_name", "off", "waiting", "not_allowed", "self", "empty", "ruleset", "external"] as const;
export type TellRefusal = (typeof TELL_REFUSALS)[number];

export const TELL_DECISIONS = ["routed", "refused"] as const;
export type TellDecision = (typeof TELL_DECISIONS)[number];

/** What is known about the sender. `admin` undefined: the game could not be asked, or did not answer. */
export interface Sender {
  admin?: boolean;
  /** The account's admin level, when the game's bridge reports it. */
  level?: number;
}

/** The highest admin level a name can ask for. */
export const NAME_LEVEL_MAX = 100;

export interface Routing {
  decision: TellDecision;
  /** Empty when the tell was routed. */
  reason: TellRefusal | "";
  /** The name it was sent to, as the names table spells it; undefined when there is no such name. */
  name?: string;
  /** That name's mode. */
  mode?: string;
  /** One sentence for a person. */
  note: string;
  /** For a refusal by the ruleset: what the sender is told (refusalAnswer). */
  said?: string;
}

/** An agent that is not told in game (#510), as a tell to one of its names is answered: its name, and where it is reached. */
export interface ExternalAgent {
  name: string;
  reached: string;
}

/**
 * What the server's ruleset says about names and tells (#324): what a player may ask for themselves (`forSelf`), whether
 * a name may be for the team alone, and the modes that do nothing but requests (the role's `forStaff`: Core3's Game
 * master), whose names the first is held to where they are saved and told. And the agents that are not told in game,
 * by mode (#510): a tell to one of their names is refused with where they are reached. Read from the ruleset as it
 * stands (tellRules); unset in a test of the routing alone: nothing is held, as before rulesets.
 */
export interface TellRules {
  ruleset: RulesetNow["ruleset"];
  forSelf: "nobody" | "team" | "everyone";
  adminLevel: "yes" | "no";
  forStaffModes: readonly string[];
  external?: Readonly<Record<string, ExternalAgent>>;
}

/** The rules of names and tells as the ruleset stands now. */
export const tellRules = (now: Pick<RulesetNow, "ruleset" | "switches">, forStaffModes: readonly string[], external?: Readonly<Record<string, ExternalAgent>>): TellRules => ({
  ruleset: now.ruleset,
  forSelf: now.switches.forSelf,
  adminLevel: now.switches.adminLevel,
  forStaffModes,
  ...(external ? { external } : {}),
});

/**
 * Is this character on the told name's own list (#510)? A name for a list of characters is a person's choice of who
 * the team is for it: one of them is on the team. A name for everyone or for the game's admins says nothing of the
 * character: whether they are an admin is asked of the game (`RoleContext.team`), never read from the name's access.
 */
export const onList = (name: TellName | undefined, player: string): boolean => name !== undefined && name.access === "list" && name.characters.includes(characterKey(player));

const rulesetOf = (rules: Pick<TellRules, "ruleset">) => `this server's ruleset (${RULESET_WORDS[rules.ruleset].label})`;

/** Why the ruleset refuses a tell to this name; undefined when it does not. */
function rulesetRefusal(name: TellName, rules: TellRules): { note: string; said: string } | undefined {
  const sandbox = rules.forStaffModes.includes(name.mode);
  if (sandbox && rules.forSelf === "nobody") return { note: `${name.name}'s agent does nothing but requests, and ${rulesetOf(rules)} lets nobody ask for things for themselves`, said: `${name.name} is not available on this server: its rules let nobody ask for things for themselves.` };
  if (sandbox && rules.forSelf === "team" && name.access === "everyone") return { note: `${name.name}'s agent does nothing but requests, the name is for everyone, and ${rulesetOf(rules)} lets the team alone ask for things for themselves`, said: `${name.name} is not available on this server: its rules let only the server's team ask for things for themselves.` };
  if (!sandbox && rules.adminLevel === "no" && name.access !== "everyone") return { note: `${name.name} is for ${name.access === "staff" ? "the game's admins" : "the characters on its list"} only, and under ${rulesetOf(rules)} every name is for everyone: a name for the team would give the team a way players do not have`, said: `${name.name} is not available on this server: its rules give the team no way players do not have.` };
  return undefined;
}

export const findName = (names: readonly TellName[], to: string): TellName | undefined => names.find((n) => characterKey(n.name) === characterKey(to));

/** The agent that is not told in game whose name, or whose kept name, this tell went to; undefined for any other. */
function externalOf(to: string, name: TellName | undefined, rules?: TellRules): ExternalAgent | undefined {
  const away = rules?.external;
  if (!away) return undefined;
  if (name) return away[name.mode];
  return Object.values(away).find((a) => characterKey(a.name) === characterKey(to));
}

/** Does the decision for this tell depend on what the game says about its sender? Only then is the game asked. */
export function needsSender(tell: { from: string; to: string; text: string }, names: readonly TellName[]): boolean {
  const name = findName(names, tell.to);
  return name !== undefined && name.on && name.answers && name.access === "staff" && tell.text.trim() !== "" && !isSelf(tell.from, tell.to, names);
}

const isSelf = (from: string, to: string, names: readonly TellName[]) => characterKey(from) === characterKey(to) || findName(names, from) !== undefined;

/** The decision for one tell: routed to a name and its mode, or refused with one reason. */
export function routeTell(tell: { from: string; to: string; text: string }, names: readonly TellName[], sender: Sender = {}, rules?: TellRules): Routing {
  const name = findName(names, tell.to);
  const known = name ? { name: name.name, mode: name.mode } : {};
  // A name's own tell is never a player's: nothing an agent sends may start a turn.
  if (isSelf(tell.from, tell.to, names)) return { decision: "refused", reason: "self", ...known, note: `${tell.from} is a name of this server, not a player` };
  // An agent that is not told in game (#510): a name kept for it, or its own name, is answered with where it is reached.
  const away = externalOf(tell.to, name, rules);
  if (away) return { decision: "refused", reason: "external", ...known, note: `${tell.to} cannot receive in-game tells. ${away.name} ${away.reached}.`, said: `${name?.name ?? tell.to} is not in the game: ${away.name} ${away.reached}.` };
  if (!name) return { decision: "refused", reason: "no_name", note: `no name ${tell.to || "(none)"} is set up on the Agents page` };
  if (!name.on) return { decision: "refused", reason: "off", ...known, note: `${name.name} is switched off` };
  // kept from before every name was answered here (issue #229): nothing answers it until a person saves it
  if (!name.answers) return { decision: "refused", reason: "waiting", ...known, note: `${name.name} was answered outside this application before an update, and waits for a person to choose its mode and save it on the Agents page` };
  if (!tell.text.trim()) return { decision: "refused", reason: "empty", ...known, note: "the tell had no text" };
  // The ruleset before who the sender is: under Official an agent that does nothing but requests (Core3's Game master) answers nobody, whoever asks (#324, #510).
  const ruled = rules ? rulesetRefusal(name, rules) : undefined;
  if (ruled) return { decision: "refused", reason: "ruleset", ...known, note: ruled.note, said: ruled.said };
  if (name.access === "staff" && sender.admin !== true) {
    return {
      decision: "refused",
      reason: "not_allowed",
      ...known,
      note: sender.admin === false ? `${name.name} answers the game's admins only, and ${tell.from} is not one` : `${name.name} answers the game's admins only, and the game could not confirm that ${tell.from} is one`,
    };
  }
  if (name.access === "staff" && (name.level ?? 0) > 0 && !((sender.level ?? -1) >= (name.level ?? 0))) {
    return {
      decision: "refused",
      reason: "not_allowed",
      ...known,
      note:
        sender.level === undefined
          ? `${name.name} answers admins of level ${name.level} and above, and the game did not say ${tell.from}'s level: its bridge does not report admin levels yet`
          : `${name.name} answers admins of level ${name.level} and above, and ${tell.from} is level ${sender.level}`,
    };
  }
  if (name.access === "list" && !name.characters.includes(characterKey(tell.from))) {
    return { decision: "refused", reason: "not_allowed", ...known, note: `${name.name} answers the characters on its list only, and ${tell.from} is not on it` };
  }
  return { decision: "routed", reason: "", ...known, note: `to ${name.name} (${name.mode}), answered here` };
}

/**
 * What a refused sender is told, for a refusal that has an answer: the name exists, and the
 * sender could do something else. Undefined: nothing is said (no such name, the name's own tell,
 * no text, a name that waits for a person: nothing speaks for it until a person saves it).
 */
export function refusalAnswer(routing: Routing, name: TellName | undefined): string | undefined {
  // an agent that is not in game is said to be elsewhere, by a name kept for it or by its own (#510)
  if (routing.decision === "refused" && routing.reason === "external") return routing.said;
  if (routing.decision !== "refused" || !name || !name.answers) return undefined;
  if (routing.reason === "off") return `${name.name} is not available right now.`;
  if (routing.reason === "ruleset") return routing.said;
  if (routing.reason === "not_allowed") return name.access === "staff" ? `${name.name} answers the server's team only.` : `${name.name} answers only the characters it was set up for.`;
  return undefined;
}

/** A refused sender is told why at most once in this long. */
export const REFUSAL_ANSWER_MS = 10 * 60_000;
/** A tell older than this when it is read is recorded and not answered: its sender has moved on. */
export const TELL_FRESH_MS = 10 * 60_000;
/** What the game said about a sender is remembered this long. */
export const SENDER_CACHE_MS = 3 * 60_000;

/** What a person asked to save for a name cannot be saved; `status` is the HTTP status the page gets. */
export class NameProblem extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

export interface NameRules {
  /** The modes of this server (the roles' names). */
  modes: readonly string[];
  /** Modes that hold every tool: never bound to a name that everyone may use. */
  ownerOnly: readonly string[];
  /** Modes this application can answer a name with (its runner): a name is bound to one of them. */
  inside: readonly string[];
  /** Modes that do nothing but give the one who asks what they ask for (`forStaff`): bound no wider than `forSelf`. */
  staffOnly?: readonly string[];
  /** The game's events a name may choose to start its turns (issue #264): the driver's own kinds; none for a driver whose events are fixed. */
  eventKinds?: readonly string[];
  /** The ruleset's switches about names (#324): what a player may ask for themselves, the widest a name of a mode that does nothing but requests may be (unset: the team), and whether a name may be for the team alone (unset: yes). */
  forSelf?: TellRules["forSelf"];
  adminLevel?: TellRules["adminLevel"];
  /** The modes that have a words-only role, and that role (#326): a name of such a mode may be set to start words only. Unset: none. */
  words?: Readonly<Record<string, string>>;
}

/**
 * A name as a person asked to save it, checked. Throws NameProblem with a sentence a person can
 * act on. The one rule that is not about form: a mode that holds every tool is never bound to a
 * name everyone may use, because then any player's words would reach it.
 */
export function checkName(input: Record<string, unknown>, rules: NameRules): TellName {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!NAME_PATTERN.test(name)) throw new NameProblem("The name is what players type after /tell: one word of 2 to 40 letters, digits, ' or -, starting with a letter.");
  const mode = typeof input.mode === "string" ? input.mode.trim().toLowerCase() : "";
  if (!rules.modes.includes(mode)) throw new NameProblem(`Choose the mode ${name} is bound to: ${rules.modes.join(", ")}.`);
  const access = typeof input.access === "string" ? input.access : "";
  if (!(NAME_ACCESS as readonly string[]).includes(access)) throw new NameProblem(`Say who may use ${name}: everyone, staff (the game's own admins) or list (the characters you name).`);
  if (rules.ownerOnly.includes(mode) && access === "everyone") {
    throw new NameProblem(`${name} cannot be bound to the ${mode} mode for everyone: that mode holds every tool, and a player's words must never reach it. Choose staff or a list of characters, or another mode.`);
  }
  // A mode that does nothing but give the one who asks what they ask for: the ruleset says the widest one of its names may be (#324, #510).
  if ((rules.staffOnly ?? []).includes(mode)) {
    const widest = rules.forSelf ?? "team";
    if (widest === "nobody") throw new NameProblem(`${name} cannot be bound to the ${mode} mode: it does nothing but what a player asks for themselves, and this server's ruleset lets nobody ask for that (the Rules page). Choose another agent, or change the ruleset first.`);
    if (widest === "team" && access === "everyone") {
      throw new NameProblem(`${name} cannot be bound to the ${mode} mode for everyone: it does nothing but give the one who asks what they ask for, and this server's ruleset lets the team alone ask for things for themselves, so any player could ask it for credits. Choose staff (the game's own admins) or a list of characters, or let everyone ask for themselves on the Rules page.`);
    }
  } else if (rules.adminLevel === "no" && access !== "everyone") {
    throw new NameProblem(`Under this server's ruleset every name is for everyone: a name for the team would give the team a way players do not have. Choose everyone for ${name}, or let the admin level count on the Rules page.`);
  }
  let level = 0;
  if (access === "staff" && input.level !== undefined && input.level !== null && input.level !== "") {
    const n = typeof input.level === "number" ? input.level : Number(input.level);
    if (!Number.isInteger(n) || n < 0 || n > NAME_LEVEL_MAX) throw new NameProblem(`The admin level is a whole number from 0 (any admin) to ${NAME_LEVEL_MAX}.`);
    level = n;
  }
  let characters: string[] = [];
  if (access === "list") {
    const raw = Array.isArray(input.characters) ? input.characters : typeof input.characters === "string" ? input.characters.split(/[\s,]+/) : [];
    const given = raw.map((c) => (typeof c === "string" ? c.trim() : "")).filter(Boolean);
    const bad = given.find((c) => !CHARACTER_PATTERN.test(c));
    if (bad !== undefined) throw new NameProblem(`"${bad.slice(0, 40)}" is not a character's first name (letters, ' and -).`);
    characters = [...new Set(given.map(characterKey))];
    if (!characters.length) throw new NameProblem(`Name at least one character who may use ${name}, or choose everyone or staff.`);
    if (characters.length > NAME_CHARACTERS_MAX) throw new NameProblem(`A name's list holds at most ${NAME_CHARACTERS_MAX} characters.`);
  }
  const greeting = typeof input.greeting === "string" ? input.greeting.trim() : "";
  if (greeting.length > NAME_GREETING_MAX || /[\r\n]/.test(greeting)) throw new NameProblem(`The greeting is one line of at most ${NAME_GREETING_MAX} characters.`);
  // Every name is answered here (issue #229), so only a mode the runner knows can be bound to one: the developer's never is.
  const inside = rules.inside;
  if (!inside.includes(mode)) {
    throw new NameProblem(`This application cannot answer ${name} in the ${mode} mode: ${inside.length ? `a name is bound to ${inside.join(", ")}` : "this server has no mode its runner can answer"}. Choose one of them.`);
  }
  const wrong = limitsProblem(input.limits);
  if (wrong) throw new NameProblem(wrong);
  const limits = limitsOf(typeof input.limits === "object" && input.limits !== null ? (input.limits as Partial<TurnLimits>) : undefined);
  // which of the game's events start a turn: only kinds this driver offers
  const offered = rules.eventKinds ?? [];
  const asked = Array.isArray(input.events) ? input.events.map((e) => (typeof e === "string" ? e.trim().toLowerCase() : "")).filter(Boolean) : [];
  const unknown = asked.find((e) => !offered.includes(e));
  if (unknown !== undefined) throw new NameProblem(offered.length ? `"${unknown.slice(0, 40)}" is not one of the game's events a turn can start from: ${offered.join(", ")}.` : "This server's names do not choose the game's events: its driver starts turns from them by its own rules.");
  const events = [...new Set(asked)];
  // what a tell may start (#326): words only where the mode has a words-only role
  const starts = input.starts === undefined || input.starts === null || input.starts === "" ? "stories" : input.starts;
  if (typeof starts !== "string" || !(NAME_STARTS as readonly string[]).includes(starts)) throw new NameProblem(`Say what a tell to ${name} may start: stories (stories and quests too) or words (words only).`);
  if (starts === "words" && !rules.words?.[mode]) throw new NameProblem(`${name} cannot be set to words only: the ${mode} mode has no words-only part. Words only is a setting of a Game Master name.`);
  // saved by a person: answered here from now on, a name kept from before the update too
  return { name, mode, access: access as NameAccess, characters, on: input.on !== false, greeting, answers: true, limits, ...(level ? { level } : {}), ...(events.length ? { events } : {}), ...(starts === "words" ? { starts: "words" as const } : {}) };
}
