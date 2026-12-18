/**
 * A tell to an agent's name, as the game's chat server writes it to the inbox file
 * (docs/design/gm-bridge-protocol.md, section 4), read by the service's own intake
 * (drivers/swg-source/tells.ts). No I/O.
 */
import { createHash } from "node:crypto";

export interface InboxTell {
  ts: string;
  from: string;
  to: string;
  text: string;
  /** Where the sender stood, when the line says (`planet`, with `x` and `z`): "tatooine 3470 -4850". */
  where?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One line of agent-inbox.jsonl: `{"ts","type":"tell","from","to","text"}`. Anything else is undefined. */
export function parseInboxLine(line: string): InboxTell | undefined {
  const raw = line.trim();
  if (!raw.startsWith("{")) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(v) || v.type !== "tell") return undefined;
  if (typeof v.from !== "string" || !v.from.trim() || typeof v.text !== "string") return undefined;
  const tell: InboxTell = {
    ts: typeof v.ts === "string" ? v.ts : "",
    from: v.from.trim(),
    to: typeof v.to === "string" ? v.to : "",
    text: v.text,
  };
  if (typeof v.planet === "string" && /^[a-z0-9_]{1,40}$/.test(v.planet)) {
    const at = typeof v.x === "number" && typeof v.z === "number" && Number.isFinite(v.x) && Number.isFinite(v.z) ? ` ${Math.round(v.x)} ${Math.round(v.z)}` : "";
    tell.where = `${v.planet}${at}`;
  }
  return tell;
}

/** A character's name as a key: trimmed, lower case. */
export const characterKey = (name: string): string => name.trim().toLowerCase();

/**
 * What makes a tell the same tell when its line is read again: its time, its sender and its text.
 * A line read again (after a restart, or from a new file) gets the same key.
 */
export function tellKey(tell: Pick<InboxTell, "ts" | "from" | "text">): string {
  const from = characterKey(tell.from);
  const h = createHash("sha256").update(`${tell.ts}\u0000${from}\u0000${tell.text}`).digest("hex").slice(0, 16);
  return `${tell.ts || "-"}:${from}:${h}`;
}

/** `god=true admin=false` out of the bridge's inspect line; a missing field is false. */
export function parseStaffFlags(inspectText: string): { god: boolean; admin: boolean; adminLevel?: number } {
  // `adminLevel`: the AdminLevel of the account's row in the game's admin table, when the bridge says it.
  // Not `level`, which is the character's level.
  const level = /(?:^|\s)adminLevel=(\d{1,3})(?:\s|$)/.exec(inspectText)?.[1];
  return { god: /(^|\s)god=true(\s|$)/.test(inspectText), admin: /(^|\s)admin=true(\s|$)/.test(inspectText), ...(level !== undefined ? { adminLevel: Number(level) } : {}) };
}

/** How long what the game said about a character's place on the team is remembered (#510): as long as a sender's. */
const TEAM_CACHE_MS = 3 * 60_000;

/**
 * Whether a character is on the server's team, asked of the game and remembered a few minutes (#510, `RoleContext.team`):
 * a turn with several requests asks once. `ask` answers undefined, or throws, when the game cannot say: nothing is
 * remembered then, and the character is not taken for one of the team.
 */
export function teamCheck(ask: (player: string, signal?: AbortSignal) => Promise<boolean | undefined>, now: () => number = Date.now): (player: string, signal?: AbortSignal) => Promise<boolean | undefined> {
  const known = new Map<string, { at: number; team: boolean }>();
  return async (player, signal) => {
    const key = characterKey(player);
    const was = known.get(key);
    if (was && now() - was.at <= TEAM_CACHE_MS) return was.team;
    const team = await ask(key, signal).catch(() => undefined);
    if (team === undefined) return undefined;
    known.set(key, { at: now(), team });
    while (known.size > 500) known.delete(known.keys().next().value as string);
    return team;
  };
}
