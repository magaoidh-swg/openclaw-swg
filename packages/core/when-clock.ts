/**
 * The clock's one write for a kind whose time is computed (issue #495; decision D3 of docs/design/domain.md).
 *
 * Whether a server event is in force is asked of `inForce` (when.ts) on each read and kept nowhere. One thing
 * is written: an approved event whose time cannot come again (its `ends` has passed and it does not come
 * back every year) is set to `ended`, with a line in the activity and one in its own history. So the Server lore
 * list stops showing a past event as approved. An event that comes back every year is never over: it stays
 * approved between its windows.
 *
 * Nothing in the game is asked or changed here: the holiday an ended event named is stopped by the holiday
 * sync, and its attendance is closed and paid by the attendance sync, each by the same dates, whichever
 * runs first (drivers/swg-source/holidays.ts, events.ts). It runs whether or not the arcs' schedule is
 * switched off or held: an event that is over is over, and saying so starts and places nothing.
 *
 * Every state is in the store, so a restart loses nothing: what was over while the service was down is
 * ended at the first tick.
 */
import { CANON_STATES, type Store } from "./store.js";
import { inForce } from "./when.js";

/** Who the activity and an entry's history name for what the clock did. */
export const CLOCK = "clock";

/** One entry the clock ended this minute. */
export interface LoreMove {
  id: string;
  kind: string;
  title: string;
  what: "ended";
  text: string;
}

/**
 * End every server event in the lore whose time is over for good. Answers what it ended; an entry another
 * process ended first, or a person moved meanwhile, is left as it is and not reported.
 */
export async function endOver(store: Pick<Store, "listContent" | "moveContentState" | "recordCall">, nowMs: number): Promise<LoreMove[]> {
  const now = new Date(nowMs).toISOString();
  const moves: LoreMove[] = [];
  for (const c of await store.listContent({ kind: "event", states: CANON_STATES })) {
    const force = inForce(c, nowMs);
    if (force.state !== "over") continue;
    if (!(await store.moveContentState(c.id, c.state, "ended", CLOCK, now))) continue;
    const text = `the server event "${c.title}" (${c.id}) is ended: ${force.why}`;
    await store.recordCall({ ts: now, role: "service", client: CLOCK, tool: "lore", args: JSON.stringify({ id: c.id, state: "ended" }), result: text, isError: false, ms: 0 });
    moves.push({ id: c.id, kind: c.kind, title: c.title, what: "ended", text });
  }
  return moves;
}
