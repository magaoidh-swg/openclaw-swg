/**
 * Container-log helpers every era's driver shares: turning the agent's `since`
 * into what the Docker API takes, and filtering the timestamped lines it returns.
 */

/**
 * Docker's `since` is an integer second. Ask one second early, then
 * `parseLogLines` drops anything older than the exact timestamp.
 */
export function dockerSince(since: string): string {
  if (/^\d{4}-\d\d-\d\dT/.test(since)) {
    const exact = Date.parse(since);
    if (!Number.isNaN(exact)) return String(Math.floor((exact - 1000) / 1000));
  }
  return since;
}

const DURATION_UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

/**
 * `docker logs --since` takes an RFC 3339 time, a Unix time, or a Go duration
 * (`10m`, `1h30m`), and the CLI turns a duration into a time before calling
 * the API. The API itself takes only a Unix time, so this does the CLI's part.
 * Returns an ISO time, or null if the text is none of those.
 */
export function resolveSince(since: string, nowMs: number): string | null {
  const text = since.trim();
  if (/^\d{4}-\d\d-\d\dT/.test(text)) return Number.isNaN(Date.parse(text)) ? null : text;
  if (/^\d+(\.\d+)?$/.test(text)) return new Date(Number(text) * 1000).toISOString();
  if (!/^(\d+(\.\d+)?(ms|s|m|h))+$/.test(text)) return null;
  let ms = 0;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)) {
    ms += Number(m[1]) * (DURATION_UNITS[m[2] ?? "s"] ?? 0);
  }
  return new Date(nowMs - ms).toISOString();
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
