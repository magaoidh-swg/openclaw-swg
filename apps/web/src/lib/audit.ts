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
