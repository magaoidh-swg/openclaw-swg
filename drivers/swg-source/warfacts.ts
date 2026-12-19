/**
 * Who holds a war region, as a fact of the game a phase's or a theme's `until` names (issue #499).
 *
 * The game's score is read with the bridge's read-only `world action=gcw_status region=<category>` (bridge 9), one
 * region at a time, and kept here. A condition asks the cache, never the game: the arcs' clock, a page and an agent's
 * tool all read the same answer, and a region is read at most once in WAR_READ_MS however many phases, themes, pages
 * and players there are. Only regions a condition asked about in the last WAR_WANT_MS are read, so the cost is the
 * number of regions the lore names, not the number of players online.
 *
 *   condition checked (conditions.ts, kind war) → war(region): the cached answer, and the region is marked wanted
 *   facts() (each arcFacts call)  → refresh: every wanted region whose answer is older than WAR_READ_MS (or whose read
 *                                   failed WAR_RETRY_MS ago) is read again, one at a time, waited for WAR_WAIT_MS at most
 *
 * Not known is never taken for true: a region that was never read, whose read failed, whose answer is older than
 * WAR_STALE_MS, or where the game holds under one point (the bridge's `unknown`; the engine would say 50) is undefined
 * to the condition, which then waits. A restart of the service empties the cache: the first check after it is not
 * known, and the next minute's is read.
 *
 * No store, no game state: the cache is memory only.
 */
import type { Facts, WarFact } from "../../packages/core/conditions.js";
import { readWarScore, type RegionScore } from "./warscore.js";

/** A region is read again at most this often. */
export const WAR_READ_MS = 5 * 60_000;
/** A read that failed is tried again after this long. */
export const WAR_RETRY_MS = 60_000;
/** An answer older than this is not known any more: the score moves, and an old one would move an arc on a guess. */
export const WAR_STALE_MS = 3 * WAR_READ_MS;
/** A region no condition asked about for this long is not read any more. */
export const WAR_WANT_MS = 30 * 60_000;
/** The most regions read in one refresh; the rest wait for the next one, the longest waiting first. */
export const WAR_REGIONS_MAX = 24;
/** How long facts() waits for a refresh before it answers with what the cache holds. */
export const WAR_WAIT_MS = 3000;

export interface WarFactsDeps {
  /**
   * Read one region's score from the game; undefined when it cannot be read (the bridge is older than 9, the game does
   * not answer, it refused, or it answered in words this server does not know). Never sees a player.
   */
  read: (region: string, signal?: AbortSignal) => Promise<RegionScore | undefined>;
  now: () => number;
}

interface Kept {
  /** When the last read was tried. */
  tried: number;
  /** The last answer that was read, and when. */
  fact?: WarFact;
}

export interface WarFacts {
  /** The facts a condition reads: who holds each region, as last read. Refreshes the wanted regions first, waiting WAR_WAIT_MS at most. */
  facts(): Promise<Pick<Facts, "war">>;
  /** Read every wanted region that is due, one at a time. Answers how many reads were made. */
  refresh(signal?: AbortSignal): Promise<number>;
  /** The answer a condition gets for a region now (and the region is wanted from now on). */
  war(region: string): WarFact | undefined;
}

export function createWarFacts(d: WarFactsDeps): WarFacts {
  const kept = new Map<string, Kept>();
  const wanted = new Map<string, number>();
  let running: Promise<number> | undefined;

  const war = (region: string): WarFact | undefined => {
    const now = d.now();
    wanted.set(region, now);
    const fact = kept.get(region)?.fact;
    if (!fact || now - Date.parse(fact.read) > WAR_STALE_MS) return undefined;
    return fact.imperial === undefined ? { points: fact.points, read: fact.read, ...(fact.pending ? { pending: fact.pending } : {}) } : fact;
  };

  async function readDue(signal?: AbortSignal): Promise<number> {
    const now = d.now();
    for (const [region, at] of wanted) if (now - at > WAR_WANT_MS) wanted.delete(region);
    const due = [...wanted.keys()]
      .filter((region) => {
        const k = kept.get(region);
        if (!k) return true;
        const ok = k.fact !== undefined && Date.parse(k.fact.read) >= k.tried;
        return now - k.tried >= (ok ? WAR_READ_MS : WAR_RETRY_MS);
      })
      // the longest waiting first (never read before all): past WAR_REGIONS_MAX, every wanted region gets its turn
      .sort((a, b) => (kept.get(a)?.tried ?? Number.NEGATIVE_INFINITY) - (kept.get(b)?.tried ?? Number.NEGATIVE_INFINITY))
      .slice(0, WAR_REGIONS_MAX);
    let reads = 0;
    for (const region of due) {
      if (signal?.aborted) break;
      const tried = d.now();
      const was = kept.get(region);
      kept.set(region, { tried, ...(was?.fact ? { fact: was.fact } : {}) });
      reads += 1;
      const score = await d.read(region, signal).catch(() => undefined);
      // the score as the game reports it; points a grant gave that it has not counted yet are kept beside it, never added
      if (score && score.region === region) kept.set(region, { tried, fact: { ...(score.imperial !== undefined ? { imperial: score.imperial } : {}), points: score.points, read: new Date(tried).toISOString(), ...(score.pending ? { pending: score.pending } : {}) } });
    }
    return reads;
  }

  const refresh = (signal?: AbortSignal): Promise<number> => {
    // one refresh at a time: a second caller waits for the one under way
    running ??= readDue(signal).finally(() => {
      running = undefined;
    });
    return running;
  };

  return {
    war,
    refresh,
    async facts() {
      if (wanted.size) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([refresh().catch(() => 0), new Promise((resolve) => (timer = setTimeout(resolve, WAR_WAIT_MS)))]);
        clearTimeout(timer);
      }
      return { war };
    },
  };
}

/** The reader of one region through the bridge: bridge 9's read-only `world action=gcw_status`. */
export function bridgeWarReader(o: {
  /** Throws when the game's bridge does not have gcw_status (older than 9). */
  needAnswer: (signal?: AbortSignal) => Promise<void>;
  bridge: (verb: string, params: Record<string, string>, signal?: AbortSignal) => Promise<{ ok: boolean; text: string }>;
}): WarFactsDeps["read"] {
  return async (region, signal) => {
    try {
      await o.needAnswer(signal);
      const reply = await o.bridge("world", { action: "gcw_status", region }, signal);
      if (!reply.ok) return undefined;
      const score = readWarScore(reply.text);
      return score?.kind === "region" ? score.score : undefined;
    } catch {
      return undefined;
    }
  };
}

/**
 * A war `until` names a region of the game's war score table: nothing is invented. `names`: the table's categories;
 * undefined when it cannot be read now, and the region is then taken as written.
 */
export function warUntilProblems(region: string, where: string, names: readonly string[] | undefined, ends = "ends"): string[] {
  if (!names?.length || names.includes(region)) return [];
  return [`${where} ${ends} on who holds ${region}, and the game's war score table has no such region: pick one it lists (the region picker, or world action=gcw_status planet=<planet>)`];
}
