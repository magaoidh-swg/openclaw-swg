// The login message card of the News page: what it says. No React, so the wording is tested as it
// is (packages/web/login.test.ts).

/** The game's login message as the service reports it (GET /api/news, `login`). */
export interface LoginView {
  /** Whether this game's bridge can read and set the message. */
  has: boolean;
  /** Why not, in a sentence, when it cannot (the game is down, or its bridge is older). */
  missing?: string;
  /** What the game shows at login now. `set` false: the game's own welcome line. */
  game?: { set: boolean; text?: string };
  /** What this service last set, when, and for what. */
  kept?: { text: string; at: string; by: string; source: string };
  /** The switch: show the running arc's phase as the login message. */
  arc: boolean;
}

export const loginWords = {
  about: "One line every player reads in red when they log in, and with /motd. A headline is news about what happened; this is for what everyone must know now: a restart tonight, an event that has begun.",
  saved: "The game saves this message itself: it is still there after a restart, and stays until it is cleared here or in the game.",
  arc: "On: when a phase of an arc begins, its arc and phase title become the login message, and it is cleared when the arc ends. A message you set here yourself is never written over: clear it first. Turning the switch off clears a message the switch set.",
};

/** What the game shows at login now, or why that cannot be said. */
export function loginNow(login: LoginView): string {
  if (!login.has) return login.missing ?? "The login message cannot be read now.";
  if (!login.game) return "The game did not say what its login message is.";
  return login.game.set ? `Players read at login: "${login.game.text ?? ""}"` : "No login message is set: players read the game's own welcome line.";
}

/** Who set the message that the service remembers, without the time (the page adds it). */
export function loginKept(kept: NonNullable<LoginView["kept"]>): string {
  return kept.source.startsWith("arc:") ? "Set by the switch below for a running arc's phase," : `Set by ${kept.by === "operator" ? "a person on this page" : kept.by},`;
}

/** One line about the game's bridge for the Now page; undefined when the service said nothing (the game is down, or an older service). */
export function bridgeWords(
  bridge: { text: string; bridge?: number; hello?: boolean; scripted?: string; payout?: { loot: string; xp: string }; handbackMode?: boolean; lacks: Array<{ use: string; since: number }> } | null | undefined,
): { text: string; lacks: string[]; needs?: number; scripts?: { refused: boolean; text: string }; payout?: string; handback?: string } | undefined {
  if (!bridge) return undefined;
  const lacks = bridge.lacks.map((l) => l.use);
  const head = bridge.text.split("; not in this game:")[0] ?? bridge.text;
  const scripts = scriptsWords(bridge);
  const payout = payoutLine(bridge.payout);
  return {
    text: head,
    lacks,
    ...(lacks.length ? { needs: Math.max(...bridge.lacks.map((l) => l.since)) } : {}),
    ...(scripts ? { scripts } : {}),
    ...(payout ? { payout } : {}),
    ...(bridge.handbackMode ? { handback: HANDBACK_MODE_WORDS } : {}),
  };
}

/** A game server in handback mode (GM bridge 10, #566): said as a warning on Home, since the game master does nothing there. */
export const HANDBACK_MODE_WORDS =
  "The game server that answered is in handback mode: it observes no player, refuses what the game master would place and cleans what a character carries of it at login. It is the step before the bridge is taken out of the game; handback action=resume on the Setup page ends it";

/** What a creature the game master places pays when a call does not say (GM bridge 10's hello). */
export function payoutLine(payout: { loot: string; xp: string } | undefined): string | undefined {
  if (!payout) return undefined;
  const loot = payout.loot === "none" ? "drops no loot" : payout.loot === "stock" ? "drops its own loot" : `loot ${payout.loot}`;
  const xp = payout.xp === "stock" ? "gives the game's own combat experience" : payout.xp === "none" ? "gives no experience" : `experience ${payout.xp}`;
  return `A creature the game master places ${loot} and ${xp}, unless the call says otherwise (its own loot is a gift, held by the ruleset like one)`;
}

/** The lease as the service holds it (bridge 10, #539): see LeaseView in api.ts. Kept here without React, so it is tested as it is. */
export interface LeaseWordsIn {
  on: boolean;
  off?: { why: string; by: string; at: string };
  note?: string;
  /** The switch cannot be read: nothing is renewed until it can be (fail closed). */
  unreadable?: string;
  processes: Array<{ pid: string; scene: string; state: "leased" | "off" | "refused" | "unanswered" | "lost" | "handback"; at: string; left?: number; why?: string }>;
}

/**
 * The bridge's lease in words (#539), for Home's Server card and the Setup page: a head line, its tone, and a line for
 * each game server process. Undefined when the service said nothing (no game, an older service).
 */
export function leaseWords(lease: LeaseWordsIn | null | undefined, now = Date.now()): { level: "on" | "off" | "partial" | "none"; head: string; lines: string[] } | undefined {
  if (!lease) return undefined;
  const lines = lease.processes.map((p) => {
    // what the game last answered, and how long ago: never a time left counted down here (a lease can end from outside)
    const age = Math.max(0, Math.round((now - Date.parse(p.at)) / 1000));
    const ago = age < 120 ? `${age} s ago` : `${Math.round(age / 60)} min ago`;
    if (p.state === "leased") return `${p.scene} (process ${p.pid}): leased; the game said ${p.left ?? 0} s left, ${ago}`;
    if (p.state === "lost") return `${p.scene} (process ${p.pid}): not leased; the game said so ${ago} (${p.why ?? "it holds no lease"}), and it is being renewed`;
    if (p.state === "off") return `${p.scene} (process ${p.pid}): no lease, switched off`;
    if (p.state === "refused") return `${p.scene} (process ${p.pid}): not leased, the game refused: ${p.why ?? "no reason given"}`;
    // handback mode ended the lease there (#566): nothing is renewed until it ends and the game master is switched on
    if (p.state === "handback") return `${p.scene} (process ${p.pid}): no lease, in handback mode: nothing is renewed there until handback mode ends (End handback mode) and the game master is switched on`;
    return `${p.scene} (process ${p.pid}): not leased, no answer (${p.why ?? "it may be starting"}); tried again within a minute`;
  });
  if (lease.unreadable) return { level: "off", head: lease.unreadable, lines };
  if (!lease.on) {
    const off = lease.off;
    return {
      level: "off",
      head: `The game master is switched off in the game${off ? ` (${off.why}; by ${off.by === "operator" ? "a person" : off.by}, ${off.at.slice(0, 16).replace("T", " ")})` : ""}: it holds no lease, so the game observes no player, refuses what the game master would place, and removes what it placed. Switch it on again on the Setup page`,
      lines,
    };
  }
  if (lease.note) return { level: "none", head: lease.note, lines };
  if (!lease.processes.length) return { level: "none", head: "No game server has been leased yet: it is tried every minute", lines };
  const without = lease.processes.filter((p) => p.state !== "leased").length;
  const handback = lease.processes.filter((p) => p.state === "handback").length;
  if (handback) return { level: "partial", head: `${handback} of ${lease.processes.length} game servers are in handback mode, which ended the lease there: no lease is renewed there until a person ends handback mode, and the game master is switched on`, lines };
  if (!without) return { level: "on", head: `The game master holds its lease on every game server (${lease.processes.length}): renewed every 5 minutes for 15`, lines };
  return {
    level: "partial",
    head: `${without} of ${lease.processes.length} game servers hold no lease from this service: there the game observes no player and refuses what the game master places, until the next renewal takes`,
    lines,
  };
}

export const LEASE_TONE: Record<"on" | "off" | "partial" | "none", string> = {
  on: "text-muted-foreground",
  off: "rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300",
  partial: "text-amber-600 dark:text-amber-400",
  none: "text-amber-600 dark:text-amber-400",
};

/**
 * What the game does with a template that has scripts of its own (GM bridge 10, issue #566): the second lock of issue
 * #267. Undefined when the service did not say (an older service, the game is down, or an older bridge, which the
 * bridge's own warning already names).
 */
export function scriptsWords(bridge: { scripted?: string }): { refused: boolean; text: string } | undefined {
  if (bridge.scripted === undefined) return undefined;
  if (bridge.scripted === "refuse") {
    return {
      refused: true,
      text: "The game refuses a world object or a prop whose template has scripts of its own, unless the game master keeps them: it keeps them for a container or a sign, and for any template only with the Developer key. Any other is refused before it is sent, since the game runs a template's scripts as it makes the object",
    };
  }
  return { refused: false, text: `The game says it does "${bridge.scripted}" with a template's scripts, which this service does not know: update the game's scripts to GM bridge 10` };
}

/** The bridge whose hello says whether the game was started with the character builder on (the protocol's version table). */
export const BUILDER_BRIDGE = 8;

/**
 * Whether this game was started with the character builder switched on (issue #267), for Home's Server card: `credits` (it hands out credits too) is the strongest warning, `on` a warning, `off`, `fits` and
 * `unknown` are plain. `fits`: the server's ruleset lets every player ask for themselves and gives when asked (Personal,
 * Testing, or a Custom that sets both, #511), so a builder that is on is no warning. Undefined when the service said
 * nothing of the bridge (an older service, or the game is down).
 */
export function builderWords(
  bridge: { bridge?: number; hello?: boolean; builder?: boolean; builderCredits?: boolean } | null | undefined,
  fits = false,
): { level: "credits" | "on" | "fits" | "off" | "unknown"; text: string } | undefined {
  if (!bridge) return undefined;
  if (fits && bridge.builder === true) {
    return { level: "fits", text: `This game was started with the character builder switched on${bridge.builderCredits === true ? ", and it hands out credits" : ""}. That fits this server's rules: every player may ask for themselves, and gifts are given when asked` };
  }
  const fix = "Switch [CharacterBuilder] builderEnabled off in the game's configuration and restart the game, with nobody online and after a backup, unless you want that";
  if (bridge.builder === true && bridge.builderCredits === true) {
    return { level: "credits", text: `This game was started with the character builder switched on, and it hands out credits: any player who reaches a builder terminal, or holds a blue frog, can take credits, items and skills, and nothing of it is counted against a budget or recorded here. ${fix}` };
  }
  if (bridge.builder === true) {
    return { level: "on", text: `This game was started with the character builder switched on: any player who reaches a builder terminal, or holds a blue frog, can take items and skills, and nothing of it is counted against a budget or recorded here. It hands out no credits ([CharacterBuilder] creditsEnabled is off). ${fix}` };
  }
  if (bridge.builder === false) {
    return { level: "off", text: "This game was started with the character builder switched off: a builder terminal or a blue frog gives a player nothing (an account with god level is let through by the game all the same)" };
  }
  const name = bridge.hello ? `bridge ${bridge.bridge ?? "?"}` : "bridge 0";
  return { level: "unknown", text: `Whether this game was started with the character builder switched on is not known: bridge ${BUILDER_BRIDGE} reports it, and this game runs ${name}. Look at [CharacterBuilder] builderEnabled in the game's configuration` };
}

/** The colour of the builder's sentence: the strongest warning when it hands out credits. */
export const BUILDER_TONE: Record<"credits" | "on" | "fits" | "off" | "unknown", string> = {
  credits: "rounded-md border border-red-500/50 bg-red-500/10 p-3 font-medium text-red-700 dark:text-red-300",
  on: "rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300",
  fits: "text-muted-foreground",
  off: "text-muted-foreground",
  unknown: "text-muted-foreground",
};
