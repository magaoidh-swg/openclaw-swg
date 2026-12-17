// The Audit page (issue #333): how each of the game's records is worded. No imports, so it is tested as it is
// (packages/web/audit.test.ts).

/** A record's state as the report gives it, in words. */
export function recordState(state: string): { label: string; tone: "good" | "bad" | "unknown" } {
  switch (state) {
    case "on":
      return { label: "on", tone: "good" };
    case "off":
      return { label: "off", tone: "bad" };
    case "never":
      return { label: "never recorded", tone: "bad" };
    default:
      return { label: "not known", tone: "unknown" };
  }
}

/** The days a person may choose. */
export const AUDIT_DAYS = [7, 30, 90] as const;

/**
 * The lines that turn the game's customer service and god mode logs on, in its exe/linux/localOptions.cfg (packages/core/audit.ts
 * LOG_LINES_TO_ADD, held equal by a test), then a restart of the game.
 */
export const LOG_LINES_TO_ADD: readonly string[] = ["[SharedLog]", "logTarget=file:logs/customerService.log{c-!CustomerService}", "logTarget=file:logs/godMode.log{c-!GodMode}"];

/** A kind of line of the game's own log, as the page names it (packages/core/game-log.ts GameLogKind). */
export function logKind(kind: string): string {
  switch (kind) {
    case "command":
      return "admin command";
    case "refused":
      return "refused";
    case "console":
      return "console command";
    case "god mode":
      return "god mode";
    case "trade":
      return "trade";
    case "credits":
      return "credits";
    case "script":
      return "written by a script";
    default:
      return "other";
  }
}

/** A size in words. */
export function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

/** What was read of one of the game's log files, in words. */
export function fileRead(f: { path: string; bytes: number; read: number }): string {
  return f.read >= f.bytes ? `${f.path}, all ${size(f.bytes)}` : `${f.path}, the newest ${size(f.read)} of ${size(f.bytes)}`;
}
