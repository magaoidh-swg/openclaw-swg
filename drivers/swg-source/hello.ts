/**
 * What the game's GM bridge is: its protocol, the version of its scripts, the verbs it has and
 * whether eval is on. The game says so itself with the verb `hello` (bridge 1 and later); a game
 * that does not answer `hello` runs bridge 0, the scripts from before they carried a version.
 *
 * Pure: no Docker and no store. The service asks once for each start of the game (verbs.ts) and
 * every tool path that needs a verb the game lacks answers with `missingVerb`, one sentence that
 * names both versions, instead of sending the call and guessing from silence.
 */
import { BRIDGE_METHODS, type BridgeMethod } from "./bridge.js";

/**
 * The version of the bridge's scripts that first had each verb. 0: before the scripts carried a
 * version (no `hello`). A new verb is added here with the version of the scripts that bring it;
 * `hello.test.ts` fails when a verb of BRIDGE_METHODS has no row.
 */
export const BRIDGE_SINCE: Readonly<Record<BridgeMethod, number>> = {
  ping: 0,
  whois: 0,
  inspect: 0,
  quest: 0,
  faction: 0,
  badge: 0,
  collection: 0,
  objvar: 0,
  inventory: 0,
  lots: 0,
  broadcast: 0,
  grant: 0,
  act: 0,
  spawn: 0,
  destroy: 0,
  tell: 0,
  qatool: 0,
  eval: 0,
  scene: 0,
  actor: 0,
  narrate: 0,
  chronicle: 0,
  situation: 0,
  prop: 0,
  world: 0,
  wake: 0,
  // The news script came just before the version did: a game is known to have it from bridge 1.
  news: 1,
  hello: 1,
  ask: 1,
  map: 1,
  waypoint: 1,
  motd: 1,
  // read only: how rich the ground is in a resource type, on the planet's own game server (issue #173)
  resource: 1,
  // the place check without eval, with a line of sight from an anchor (issue #138); the game side is specified on that issue
  place: 3,
  // a shipped holiday started and stopped (issue #154); the game side is specified on that issue
  holiday: 4,
  // a planet's weather, set and read back as the verb set it (issue #213; swgsource-dsrc pull request 21)
  weather: 3,
  // the game's own hunting ground, a lair, placed, checked and removed (issue #226; swgsource-dsrc pull request 23)
  lair: 5,
  // the countdown bar closed before its end (issue #396; swgsource-dsrc pull request 27)
  timer_close: 9,
  // the service's lease on each game server: without it the game observes no player and keeps nothing the bridge placed
  // (issues #539, #540; swgsource-dsrc pull request 31)
  lease: 10,
  // notice one fact about a player once: a step of a stock quest, a group joined, a collection slot crossed (issues #556, #558)
  interest: 10,
  // an immediate effect of the game's storyteller table, at a place or at a player (issue #542)
  effect: 10,
  // what the bridge left that the game keeps, read (issue #540) and cleaned (issue #566)
  handback: 10,
};

/**
 * What the final scripts of bridge 10 answer in `hello` (issue #566; swgsource-dsrc pull requests 33, 34 and 35), and
 * the service needs: a template with scripts of its own is refused (`scripted=refuse`), what a placed creature pays
 * (`payout=loot:none,xp:stock`), `handback` that cleans (`handbackClean=1`), windows of `ask` that close at their time
 * and the end of their lease and take `action=close` (`askEnds=1`), `gcw_status` that names the grants the score does
 * not show yet (`gcwPending=1`), and windows that open only on a game server process holding a live lease, refused
 * otherwise in a failed result (`leaseOpens=1`). A bridge 10 without them is from before its final scripts, and is
 * refused as an older bridge is.
 */
export const FINAL_TEN = { scripted: "refuse", payout: { loot: "none", xp: "stock" }, handbackClean: true, askEnds: true, gcwPending: true, leaseOpens: true } as const;

/** The bridge this service needs (docs/design/gm-bridge-protocol.md, section 6): it speaks bridge 10 and no older one. */
export const BRIDGE_REQUIRED = 10;

/**
 * What a verb's reply gained after the verb came, with the version of the scripts that first answers it. The
 * service reads it only from a game whose `hello` reports that bridge or later: an older one keeps its old answers.
 */
export const BRIDGE_ANSWERS_SINCE = {
  // place's v= also answers "@" (within a building's bounds) and "~" (the engine's cached answer of an earlier point)
  // (issue #238; swgsource-dsrc pull request 24)
  placeSight: 6,
  // ask takes kind=ok: a message with an OK button only, answered "yes" on OK and "closed" otherwise; a playable story's
  // plain message is shown with it and completed on OK (issue #313; swgsource-dsrc pull request 26)
  askOk: 8,
  // hello says whether the game was started with the character builder switched on (builder=) and whether it hands out
  // credits (builderCredits=) (issue #267; swgsource-dsrc pull request 26)
  builder: 8,
  // quest takes action=signal (wake a step that waits for a signal, as the game's own sender does), and its status lists
  // the steps waiting for a signal (issue #391; swgsource-dsrc pull request 27)
  questSignal: 9,
  // narrate takes how=timer: the game's countdown bar with a prompt of ours, closed by the game at zero (issue #396;
  // swgsource-dsrc pull request 27)
  narrateTimer: 9,
  // world takes action=gcw_status: a war region's score read, or a planet's regions (issue #499; swgsource-dsrc pull request 27)
  gcwStatus: 9,
  // news set takes ttl (required) and the edition ends by itself on the game's own clock; news action=get says what a
  // planet holds (issue #394; swgsource-dsrc pull request 27). The service sends the news only to such a game
  newsEnds: 9,
  // actor do=react takes only (the one character a reaction may act on), then=attack needs it, and an actor writes a
  // scene event of kind held (issue #549; swgsource-dsrc pull request 31)
  reactOnly: 10,
  // hello says lease= leaseLeft= interestCap= reserved= (issue #538); world place, lair place, scene, prop and spawn need
  // the lease, and a NewsNet terminal calls out a stamped headline (issue #395)
  helloLease: 10,
} as const;

/** Whether this game's bridge gives that later answer. */
export const answers = (info: BridgeInfo | undefined, what: keyof typeof BRIDGE_ANSWERS_SINCE): boolean => !!info?.hello && info.bridge >= BRIDGE_ANSWERS_SINCE[what];

/** The newest bridge this service knows verbs or answers of. */
export const BRIDGE_NEWEST = Math.max(...Object.values(BRIDGE_SINCE), ...Object.values(BRIDGE_ANSWERS_SINCE));

/** What each verb above bridge 0 is for, in a few words: what a person is told is missing. */
export const VERB_USE: Partial<Record<BridgeMethod, string>> = {
  news: "the news on NewsNet terminals",
  ask: "a question in a window (a story's choice, an agent's question, a ticket's \"is it fixed?\")",
  map: "a world change's place on the planetary map",
  waypoint: "a waypoint given to a character",
  motd: "the login message",
  resource: "how rich the ground is in a resource type (resources density and richest)",
  place: "the place check without eval, and a line of sight from a character",
  holiday: "a shipped holiday started and stopped on an event's dates",
  weather: "a planet's weather held as a world change",
  lair: "a lair, the game's own hunting ground, held as a world change",
  timer_close: "the countdown bar (narrate how=timer and how=timer_close)",
  lease: "the lease that keeps the game observing players and keeping what the game master placed",
  interest: "a story step that waits for something the game notices (a quest step, a group, a collection)",
  effect: "an effect from the game's storyteller table, at a place or at a player",
  handback: "the list of what the bridge left that the game keeps (handback)",
};

export interface BridgeInfo {
  /** The start of the game this was asked in (when its container started). */
  boot: string;
  /** Whether the game answered `hello`. False: bridge 0, and everything else here is what bridge 0 is known to have. */
  hello: boolean;
  protocol: number;
  bridge: number;
  verbs: string[];
  /** Whether eval is switched on in the game's configuration; undefined when the game did not say. */
  eval?: boolean;
  /** The planet of the game server that answered. */
  scene?: string;
  /**
   * What the game does with a template that has scripts of its own, placed by world (kind object) or prop without
   * scripts=keep: `refuse` (`scripted=refuse`, bridge 10's final scripts). Undefined when it did not say.
   */
  scripted?: string;
  /** What a creature spawn, scene, world (kind npc) or lair places pays by default (`payout=loot:<v>,xp:<v>`); undefined when not said. */
  payout?: { loot: string; xp: string };
  /** `handback` takes action=clean and resume (`handbackClean=1`), and whether the game server that answered is in handback mode. */
  handbackClean?: boolean;
  handbackMode?: boolean;
  /** `ask` takes `seconds` and `action=close`, and its windows and the countdown bar close at their time, their lease's end and a handback clean (`askEnds=1`). */
  askEnds?: boolean;
  /** `gcw_status` ends with ` pending=…` while a grant made on that game server is not in the score yet (`gcwPending=1`). */
  gcwPending?: boolean;
  /** `ask` and `narrate how=timer` open nothing on a game server process that holds no live lease, and say so in a failed result (`leaseOpens=1`). */
  leaseOpens?: boolean;
  /**
   * Whether the game was started with the character builder switched on (`[CharacterBuilder] builderEnabled`), and
   * whether it hands out credits (`creditsEnabled`): `builder=` and `builderCredits=`, bridge 8 and later. Undefined
   * when the game did not say: not known.
   */
  builder?: boolean;
  builderCredits?: boolean;
  /**
   * Bridge 10 (issue #538): the lease on the game server that answered (`lease=`, `leaseLeft=` seconds), the most interests
   * a character keeps (`interestCap=`), and whether the game refuses each of the two names players tell as a character's
   * name (`reserved=gm:<0|1>,support:<0|1>`). Undefined when the game did not say.
   */
  lease?: boolean;
  leaseLeft?: number;
  interestCap?: number;
  reserved?: { gm: boolean; support: boolean };
  /** The bridge can validate and roll a direct loot grant. */
  lootGrant?: boolean;
  /** The game can complete a perform relic from a bridge-written Chronicle. */
  chroniclePerform?: boolean;
}

/** A game that does not answer `hello`: the verbs every bridge had before the scripts carried a version. */
export function bridgeZero(boot: string): BridgeInfo {
  return { boot, hello: false, protocol: 2, bridge: 0, verbs: BRIDGE_METHODS.filter((v) => BRIDGE_SINCE[v] === 0) };
}

/**
 * The text of a `hello` reply: `protocol=2 bridge=1 verbs=act,actor,… eval=1 scene=tatooine` (bridge 8 adds
 * `builder=<0|1> builderCredits=<0|1>`, bridge 10 `lease= leaseLeft= interestCap= reserved= chroniclePerform= lootGrant=`
 * and, in its final scripts, `scripted=refuse payout=loot:none,xp:stock handbackClean=1 handbackMode=<0|1> askEnds=1 gcwPending=1 leaseOpens=1`).
 * Undefined when it is not one (no bridge version, or no verbs).
 */
export function parseHello(text: string, boot: string): BridgeInfo | undefined {
  const field = (name: string) => new RegExp(`(?:^| )${name}=(\\S*)`).exec(text)?.[1];
  const bridge = Number(field("bridge"));
  const verbs = (field("verbs") ?? "").split(",").filter((v) => /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(v));
  if (!Number.isInteger(bridge) || bridge < 1 || !verbs.length) return undefined;
  const protocol = Number(field("protocol"));
  const evalOn = field("eval");
  const scene = field("scene");
  const scripted = field("scripted");
  const payout = /^loot:([a-z]{1,10}),xp:([a-z]{1,10})$/.exec(field("payout") ?? "");
  const flag = (v: string | undefined) => (v === "1" || v === "0" ? v === "1" : undefined);
  const builder = flag(field("builder"));
  const builderCredits = flag(field("builderCredits"));
  const lease = flag(field("lease"));
  const leaseLeft = Number(field("leaseLeft"));
  const interestCap = Number(field("interestCap"));
  const reserved = /^gm:([01]),support:([01])$/.exec(field("reserved") ?? "");
  const lootGrant = flag(field("lootGrant"));
  const chroniclePerform = flag(field("chroniclePerform"));
  const handbackClean = flag(field("handbackClean"));
  const handbackMode = flag(field("handbackMode"));
  const askEnds = flag(field("askEnds"));
  const gcwPending = flag(field("gcwPending"));
  const leaseOpens = flag(field("leaseOpens"));
  return {
    boot,
    hello: true,
    protocol: Number.isInteger(protocol) && protocol > 0 ? protocol : 2,
    bridge,
    verbs: verbs.sort(),
    ...(evalOn === "1" || evalOn === "0" ? { eval: evalOn === "1" } : {}),
    ...(scene && /^[a-z0-9_]{1,40}$/.test(scene) ? { scene } : {}),
    ...(scripted && /^[a-z]{1,20}$/.test(scripted) ? { scripted } : {}),
    ...(payout ? { payout: { loot: payout[1] as string, xp: payout[2] as string } } : {}),
    ...(handbackClean !== undefined ? { handbackClean } : {}),
    ...(handbackMode !== undefined ? { handbackMode } : {}),
    ...(askEnds !== undefined ? { askEnds } : {}),
    ...(gcwPending !== undefined ? { gcwPending } : {}),
    ...(leaseOpens !== undefined ? { leaseOpens } : {}),
    ...(builder !== undefined ? { builder } : {}),
    ...(builderCredits !== undefined ? { builderCredits } : {}),
    ...(lease !== undefined ? { lease } : {}),
    ...(field("leaseLeft") !== undefined && Number.isInteger(leaseLeft) && leaseLeft >= 0 ? { leaseLeft } : {}),
    ...(field("interestCap") !== undefined && Number.isInteger(interestCap) && interestCap > 0 ? { interestCap } : {}),
    ...(reserved ? { reserved: { gm: reserved[1] === "1", support: reserved[2] === "1" } } : {}),
    ...(lootGrant !== undefined ? { lootGrant } : {}),
    ...(chroniclePerform !== undefined ? { chroniclePerform } : {}),
  };
}

/** The most interests a character keeps, as the game says (8 when it did not say). */
export const interestCap = (info: BridgeInfo | undefined): number => info?.interestCap ?? 8;

/**
 * What the game does not reserve that it should (issue #538), one plain sentence each: a name players /tell to reach an
 * agent here that a player could take as a character's name, and so receive what is meant for the game master. The game's
 * bridge reserves `gm` and `support` (datatables/name/reserved.tab); `reserved=…:0` means its edit to that table is not in
 * the running game. Nothing when the game did not say (a bridge older than 10).
 */
export function reservedWarnings(info: BridgeInfo | undefined): string[] {
  if (!info?.reserved) return [];
  const out: string[] = [];
  for (const name of ["gm", "support"] as const) {
    if (info.reserved[name]) continue;
    out.push(
      `The game does not reserve the name "${name}": a player can make a character called ${name[0]?.toUpperCase()}${name.slice(1)} and read the tells players send to that name. Install the bridge's edit of datatables/name/reserved.tab (the bridge's release, install.sh), rebuild the game's tables and restart the game, with nobody online.`,
    );
  }
  return out;
}

/**
 * What a bridge 10 (or later) lacks of the final scripts of bridge 10 (FINAL_TEN), in the hello's own words; empty when
 * it has them all.
 */
export function finalTenLacks(info: BridgeInfo): string[] {
  const out: string[] = [];
  if (info.scripted !== FINAL_TEN.scripted) out.push(`scripted=${FINAL_TEN.scripted}`);
  if (info.payout?.loot !== FINAL_TEN.payout.loot || info.payout?.xp !== FINAL_TEN.payout.xp) out.push(`payout=loot:${FINAL_TEN.payout.loot},xp:${FINAL_TEN.payout.xp}`);
  if (info.handbackClean !== FINAL_TEN.handbackClean) out.push("handbackClean=1");
  if (info.askEnds !== FINAL_TEN.askEnds) out.push("askEnds=1");
  if (info.gcwPending !== FINAL_TEN.gcwPending) out.push("gcwPending=1");
  if (info.leaseOpens !== FINAL_TEN.leaseOpens) out.push("leaseOpens=1");
  return out;
}

/**
 * Whether this game's bridge is the one this service speaks (bridge 10, its final scripts): an older one is told to
 * update, never driven half-way.
 */
export const speaksRequired = (info: BridgeInfo | undefined): boolean => !!info?.hello && info.bridge >= BRIDGE_REQUIRED && !finalTenLacks(info).length;

/** The sentence for a game whose bridge is older than the one this service speaks. */
export const requiredSentence = (info: BridgeInfo): string => {
  const lacks = info.hello && info.bridge >= BRIDGE_REQUIRED ? finalTenLacks(info) : [];
  const runs = lacks.length ? `${bridgeName(info)} from before its final scripts (its hello does not answer ${lacks.join(" ")})` : bridgeName(info);
  return `this service speaks GM bridge ${BRIDGE_REQUIRED}; the game runs ${runs}: install the bridge release gm-bridge-${BRIDGE_REQUIRED}, compile, and restart the game`;
};

/** What the game's creatures pay by default and what it does with a scripted template, in a few words; undefined when not said. */
export function payoutSummary(info: BridgeInfo): string | undefined {
  if (!info.payout) return undefined;
  return `what it places pays ${info.payout.loot === "none" ? "no loot" : `loot ${info.payout.loot}`} and ${info.payout.xp === "stock" ? "the game's own experience" : `experience ${info.payout.xp}`} unless a call says otherwise`;
}

/**
 * Whether this game shows a message with an OK button only and answers it (`ask kind=ok`, bridge 8 and later). A playable
 * story's plain message is then completed when the player presses OK; on an older bridge it is completed once shown.
 */
export const asksOk = (info: BridgeInfo | undefined): boolean => answers(info, "askOk");

/** The character builder as the game reports it, in a few words; undefined when the game did not say (bridge 7 or older). */
export function builderSummary(info: BridgeInfo): string | undefined {
  if (info.builder === undefined) return undefined;
  if (!info.builder) return "the character builder off";
  return info.builderCredits ? "the character builder ON, handing out credits" : "the character builder ON (no credits)";
}

export const hasVerb = (info: BridgeInfo, verb: BridgeMethod): boolean => info.verbs.includes(verb);

/** "bridge 0 (no hello)" or "bridge 1". */
export const bridgeName = (info: BridgeInfo): string => (info.hello ? `bridge ${info.bridge}` : "bridge 0 (no hello)");

/**
 * Why a call that needs `verb` is not made on this game, in one sentence that names both versions. A game older than
 * the bridge this service speaks gets the one sentence of requiredSentence, whatever the verb; a game on it that still
 * lacks the verb was built from changed scripts: "this needs the bridge verb ... ; the game runs bridge 10: update the
 * game's scripts".
 */
export function missingVerb(verb: BridgeMethod, info: BridgeInfo): string {
  if (!speaksRequired(info)) return requiredSentence(info);
  const since = BRIDGE_SINCE[verb];
  // A bridge that says it is new enough and still lacks the verb was built from changed scripts: say which verb.
  const what = info.bridge >= since ? `this needs the bridge verb "${verb}" (in bridge ${since} and later)` : `this needs bridge ${since}`;
  return `${what}; the game runs ${bridgeName(info)}: update the game's scripts`;
}

/**
 * Why a call that needs a later answer of a verb is not made on this game, in one sentence that names both versions
 * (requiredSentence for a game older than the bridge this service speaks). The call is never sent to find out: an
 * older bridge refuses it with words of its own, or does something else.
 */
export function missingAnswer(call: string, what: keyof typeof BRIDGE_ANSWERS_SINCE, info: BridgeInfo): string {
  if (!speaksRequired(info)) return requiredSentence(info);
  return `${call} needs bridge ${BRIDGE_ANSWERS_SINCE[what]}; the game runs ${bridgeName(info)}: update the game's scripts`;
}

/**
 * Verbs that do what the service otherwise does through eval: a game lacks one only when its eval is off. With
 * eval on (or not said), the service asks through eval and nothing is missing.
 */
export const INSTEAD_OF_EVAL: ReadonlySet<BridgeMethod> = new Set<BridgeMethod>(["place"]);

/** The verbs this service uses that the game lacks, each with the bridge that has it and what it is for. */
export function lacking(info: BridgeInfo): Array<{ verb: BridgeMethod; since: number; use: string }> {
  return BRIDGE_METHODS.filter((v) => !hasVerb(info, v) && (!INSTEAD_OF_EVAL.has(v) || info.eval === false)).map((verb) => ({ verb, since: BRIDGE_SINCE[verb], use: VERB_USE[verb] ?? `the ${verb} verb` }));
}

/** One line for `status`: the bridge, its protocol, how many verbs, eval, and what is missing. */
export function bridgeSummary(info: BridgeInfo): string {
  const lacks = lacking(info);
  const head = info.hello
    ? `bridge ${info.bridge}, protocol ${info.protocol}, ${info.verbs.length} verbs, eval ${info.eval === undefined ? "unknown" : info.eval ? "on" : "off"}${info.scripted === "refuse" ? ", a template with scripts of its own refused" : ""}${payoutSummary(info) ? `, ${payoutSummary(info)}` : ""}${info.handbackMode ? ", IN HANDBACK MODE on the game server that answered (handback action=resume ends it)" : ""}${builderSummary(info) ? `, ${builderSummary(info)}` : ""}`
    : "bridge 0 (the game does not answer hello: its scripts are from before the bridge carried a version)";
  if (!lacks.length) return head;
  const need = Math.max(...lacks.map((l) => l.since));
  return `${head}; not in this game: ${lacks.map((l) => l.use).join("; ")} (bridge ${need} has ${lacks.length === 1 ? "it" : "them"}: update the game's scripts)`;
}

/** The protocol this service speaks (section 1 and 2 of docs/design/gm-bridge-protocol.md). */
export const PROTOCOL_SPOKEN = 2;

/**
 * The report of `--bridge-check` (main.ts): what the running game's bridge is, the verbs it answers, and whether
 * that is all this service uses. `ok` only for a bridge that answers hello, speaks this protocol, has every verb the
 * service uses and is at least the newest bridge it knows (a later answer of a verb counts too). `info` undefined:
 * the game could not be asked.
 */
export function bridgeCheck(info: BridgeInfo | undefined): { ok: boolean; lines: string[] } {
  if (!info) return { ok: false, lines: ["the game does not answer: is it running, and is SWG_MCP_SERVER_CONTAINER (GAME_SERVER_CONTAINER in the stack) its cluster container?"] };
  const lacks = lacking(info);
  const lines = [
    info.hello ? `installed: GM bridge ${info.bridge}, protocol ${info.protocol}` : "installed: GM bridge 0 (it does not answer hello: its scripts are from before the bridge carried a version), or none",
    `verbs: ${info.verbs.join(", ")}`,
    ...(info.eval !== undefined ? [`eval: ${info.eval ? "on ([GameServer] gmBridgeEval is set: an agent can run code inside the game)" : "off"}`] : []),
    ...(info.builder !== undefined
      ? [`character builder: ${info.builder ? `ON ([CharacterBuilder] builderEnabled): any player at a builder terminal, or holding a blue frog, takes items and skills${info.builderCredits ? ", and credits (creditsEnabled)" : ""}` : "off"}`]
      : []),
    ...(info.payout ? [`placed creatures pay by default: loot ${info.payout.loot}, experience ${info.payout.xp}`] : []),
    ...(info.handbackMode !== undefined ? [`handback mode: ${info.handbackMode ? "ON on the game server that answered (every character who logs in there is cleaned; handback action=resume ends it)" : "off"}`] : []),
    `this service uses: GM bridge ${BRIDGE_NEWEST}, protocol ${PROTOCOL_SPOKEN}`,
  ];
  const protocolOk = !info.hello || info.protocol === PROTOCOL_SPOKEN;
  if (!protocolOk) lines.push(`the game speaks protocol ${info.protocol}; this service speaks ${PROTOCOL_SPOKEN}: install the bridge release that matches this service`);
  for (const l of lacks) lines.push(`missing: ${l.verb} (GM bridge ${l.since}): ${l.use}`);
  const finalLacks = info.hello && info.bridge >= BRIDGE_REQUIRED ? finalTenLacks(info) : [];
  for (const l of finalLacks) lines.push(`missing: ${l} in hello (the final scripts of GM bridge ${BRIDGE_REQUIRED})`);
  const ok = info.hello && protocolOk && !lacks.length && info.bridge >= BRIDGE_NEWEST && !finalLacks.length;
  for (const w of reservedWarnings(info)) lines.push(`warning: ${w}`);
  if (ok) lines.push("ok: the game has everything this service uses");
  else if (protocolOk) lines.push(`not complete: install GM bridge ${BRIDGE_NEWEST} (the release gm-bridge-${BRIDGE_NEWEST}), compile, and restart the game`);
  return { ok, lines };
}
