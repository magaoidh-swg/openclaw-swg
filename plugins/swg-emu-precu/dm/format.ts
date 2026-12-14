import type { ContainerState } from "../../../packages/docker-engine/docker.js";

/**
 * Text shapes for precu_status and precu_online.
 * Tools return this text; they do not return JSON.
 */

export interface WhoClient {
  firstName?: string;
  accountID?: string | number;
  admin_level?: string | number;
  zone?: string;
  worldPositionX?: string | number;
  worldPositionY?: string | number;
  ip?: string;
  sessionSeconds?: string | number;
}

export interface Who {
  countPlayers?: number;
  uptime_secs?: number;
  clients: WhoClient[];
}

export function parseWho(stdout: string): Who | null {
  try {
    const value: unknown = JSON.parse(stdout);
    if (!value || typeof value !== "object") return null;
    const who = value as { clients?: unknown; countPlayers?: number; uptime_secs?: number };
    // A body that parses but has no clients array cannot be listed; treat it
    // as unreadable.
    if (!Array.isArray(who.clients)) return null;
    return {
      countPlayers: who.countPlayers,
      uptime_secs: who.uptime_secs,
      clients: who.clients as WhoClient[],
    };
  } catch {
    return null;
  }
}

/**
 * Log line filter: docker's `--since` is only
 * second-granular, so the caller asks a second early and this drops lines
 * from before the exact timestamp. Blank lines and a bare `>` (the console
 * prompt) are dropped. stdout is applied first, then stderr, because
 * that is the order `docker logs` prints the two captured streams in.
 */
export function parseLogLines(stdout: string, stderr: string, since: string): string[] {
  const exact = /^\d{4}-\d\d-\d\dT/.test(since) ? Date.parse(since) : null;
  const out: string[] = [];
  for (const raw of (stdout + stderr).split("\n")) {
    const sp = raw.indexOf(" ");
    if (sp < 0) continue;
    const ts = Date.parse(raw.slice(0, sp));
    const line = raw.slice(sp + 1);
    if (exact && !(ts >= exact)) continue;
    if (line.trim() === "" || line.trim() === ">") continue;
    out.push(line);
  }
  return out;
}

export function formatStatus(input: {
  /** Undefined when config serverContainer is not set. */
  serverName?: string;
  core: ContainerState | null;
  /** Undefined when config databaseContainer is not set. */
  dbName?: string;
  db: ContainerState | null;
  ready: boolean;
  who: Who | null;
  /** False when config onlineFile is not set, so the player count is unknown. */
  onlineConfigured?: boolean;
}): string {
  const { core } = input;
  const lines: string[] = [];
  if (!input.serverName || !core) {
    lines.push("game server: not configured (set config serverContainer)");
  } else {
    let head = `${input.serverName}: ${core.status}`;
    if (core.startedAt) head += ` since ${core.startedAt}`;
    if (core.restarts) head += `, ${core.restarts} restarts`;
    lines.push(head);
    if (core.image) lines.push(`  image ${core.image}`);
  }
  if (!input.dbName || !input.db) {
    lines.push("database: not configured (set config databaseContainer)");
  } else {
    lines.push(`${input.dbName}: ${input.db.status}`);
  }
  if (core?.status === "running" && input.serverName) {
    lines.push(`  console: ${input.ready ? "READY" : "starting (no READY line yet)"}`);
    if (input.who) {
      const minutes = Math.round((input.who.uptime_secs || 0) / 60);
      lines.push(`  online: ${input.who.countPlayers} player(s), uptime ${minutes} min`);
    } else if (input.onlineConfigured === false) {
      lines.push("  online: unknown (set config onlineFile)");
    }
  }
  return lines.join("\n");
}

export function formatOnline(who: Who): string {
  if (!who.clients.length) return "nobody online";
  return who.clients
    .map(
      (c) =>
        `${c.firstName}  account=${c.accountID} admin=${c.admin_level}  ${c.zone} x=${c.worldPositionX} y=${c.worldPositionY}  ip=${c.ip}  session=${c.sessionSeconds}s`,
    )
    .join("\n");
}
