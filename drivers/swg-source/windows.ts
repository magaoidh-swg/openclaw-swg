/**
 * The windows the service opens with the bridge's `ask` (bridge 10, `askEnds=1`; docs/design/gm-bridge-protocol.md,
 * "Windows and what closes them"): how long each stays open, what the service keeps of one, and when the game has
 * closed one by itself without writing any event.
 *
 * The game closes a window of `ask`, and writes nothing, at its time (`seconds`, which the service always sends), at
 * the end of the lease it was opened under (within 30 s), at a handback clean of the character, at the logout, and at
 * a planet change (an authority transfer: the window is closed at the new game server's next look). A click answers
 * only before the window's end and while its lease is the live one, so a window opened without a lease never answers:
 * the service opens none then (lease.ts `forWindows`).
 *
 * What the service keeps of each window it opened is its end and the lease token it was opened under (lease.ts
 * `epoch`): a window whose end passed, or whose token is not the service's token now, is closed in the game, and every
 * record of it is ended (verbs.ts, storyrun.ts, reward-choice.ts). A login of the player (the game reports one at
 * every planet change too) or a handback clean of them ends every window opened before it.
 *
 * Pure: no I/O.
 */

/** The longest a window of `ask` stays open (bridge 10: `seconds` is 1 to 3600). */
export const WINDOW_SECONDS_MAX = 3600;

/** The game's refusal of `ask` and of `narrate how=timer` while a handback clean of the character runs (bridge 10), word for word. */
export const HANDBACK_CLEANING = "a handback clean of this character is running; no window opens until it ends";

/** What the service says for that refusal. */
export const handbackCleaningSentence = (player: string): string => `no window was opened: a handback clean of ${player} is running in the game, and no window opens until it ends (its handback event)`;

/** The seconds a window is given so that it closes at `endsMs`: never under 1, never over WINDOW_SECONDS_MAX. */
export function windowSeconds(endsMs: number, nowMs: number): number {
  const left = Math.ceil((endsMs - nowMs) / 1000);
  return Math.min(WINDOW_SECONDS_MAX, Math.max(1, Number.isFinite(left) ? left : 1));
}

/** What the service keeps of a window it opened: when the game closes it, and the lease token it was opened under. */
export interface WindowMark {
  /** When the game closes it (ISO): its `seconds` from when it was sent. */
  ends?: string;
  /** The lease token it was opened under (lease.ts `epoch`); unset when the service keeps no lease (a test's game). */
  lease?: string;
}

/**
 * How a window ended without an answer, as the service records it: its time ran out, the lease it was opened under
 * ended, the player logged in again or changed planet, a handback clean closed it, or the service closed it itself.
 */
export type WindowEnd = "time" | "lease" | "login" | "clean" | "service";

/** A lease token's two parts: the service's run, and the count of leases that may have ended in it (lease.ts `epoch`). */
function tokenParts(token: string): { run: string; n: number } {
  const dot = token.lastIndexOf(".");
  return dot < 0 ? { run: token, n: 0 } : { run: token.slice(0, dot), n: Number(token.slice(dot + 1)) || 0 };
}

/**
 * Why the game has closed this window by itself, or undefined while it may still be open. `epoch`: the lease token now
 * (undefined: no lease kept). A window opened by an earlier run of the service is taken as still under its lease until
 * this run has seen a lease end: a renewal of a live lease keeps its id in the game, and the service cannot read the id,
 * so a restart of the service alone does not close what it had open (its time, a login and a clean still end it).
 */
export function windowGone(w: WindowMark | undefined, nowMs: number, epoch: string | undefined): "time" | "lease" | undefined {
  if (!w) return undefined;
  if (w.ends !== undefined && Date.parse(w.ends) <= nowMs) return "time";
  if (w.lease === undefined || epoch === undefined || w.lease === epoch) return undefined;
  const was = tokenParts(w.lease);
  const now = tokenParts(epoch);
  if (was.run !== now.run && now.n === 0) return undefined;
  return "lease";
}

/** How a window ended, in words for a log or a line. */
export const WINDOW_END_WORDS: Readonly<Record<WindowEnd, string>> = {
  time: "its time ran out",
  lease: "the game master's lease it was opened under ended, and the game closed it",
  login: "the player logged in again or changed planet, and the game closed it",
  clean: "a handback clean of the character closed it",
  service: "this service closed it",
};
