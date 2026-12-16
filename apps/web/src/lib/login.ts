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
export function bridgeWords(bridge: { text: string; lacks: Array<{ use: string; since: number }> } | undefined): { text: string; lacks: string[]; needs?: number } | undefined {
  if (!bridge) return undefined;
  const lacks = bridge.lacks.map((l) => l.use);
  const head = bridge.text.split("; not in this game:")[0] ?? bridge.text;
  return lacks.length ? { text: head, lacks, needs: Math.max(...bridge.lacks.map((l) => l.since)) } : { text: head, lacks };
}
