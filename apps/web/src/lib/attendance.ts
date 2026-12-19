// An event's attendance on the Server lore page (issue #325): the tokens an event may pay, the herald's fields, and how each
// character who came is worded. No imports, so it is tested as it is (packages/web/attendance.test.ts holds the list
// equal to the service's, packages/core/tokens.ts).

/** The tokens an event may pay every attendee, with their worth in the budgets (packages/core/tokens.ts). */
export const EVENT_TOKEN_OPTIONS: ReadonlyArray<{ kind: "badge" | "static_item"; name: string; label: string; worth: number; holiday?: string }> = [
  { kind: "badge", name: "bdg_community_live_event", label: "Live event badge (community)", worth: 1000 },
  { kind: "badge", name: "bdg_community_live_event_2", label: "Live event badge (community, second)", worth: 1000 },
  { kind: "badge", name: "bdg_accolade_live_event", label: "Live event accolade badge", worth: 1000 },
  { kind: "static_item", name: "item_event_halloween_coin", label: "Galactic Moon Festival coin", worth: 100, holiday: "halloween" },
  { kind: "static_item", name: "item_event_lifeday_rebel_token", label: "Life Day token (Rebel)", worth: 100, holiday: "lifeday" },
  { kind: "static_item", name: "item_event_lifeday_imperial_token", label: "Life Day token (Imperial)", worth: 100, holiday: "lifeday" },
  { kind: "static_item", name: "item_empire_day_imperial_token", label: "Empire Day token (Imperial)", worth: 100, holiday: "empireday_ceremony" },
  { kind: "static_item", name: "item_empire_day_rebel_token", label: "Remembrance Day token (Rebel)", worth: 100, holiday: "empireday_ceremony" },
  { kind: "static_item", name: "item_event_loveday_chak_heart", label: "Love Day chak heart", worth: 100, holiday: "loveday" },
];

/** The defaults of the service (packages/core/attendance.ts). */
export const ATTENDANCE_MINUTES = 10;
export const HERALD_REACH = 16;

/** An event's attendance fields as the page edits them. */
export interface AttendanceFields {
  herald: { planet?: string; x?: number; z?: number; mobile?: string; name?: string };
  minutes?: number;
  word?: string;
  reward: { kind: string; name: string; count?: number };
}

/** What GET /api/events/<id>/attendance answers. */
export interface AttendanceView {
  event: string;
  state: string;
  result?: string;
  reward: string;
  rule: string;
  herald?: string;
  opened?: string;
  closed?: string;
  warning?: string;
  /** An event that comes back every year: the year the run shown began in, and what each year before it came to. */
  year?: number;
  earlier?: Array<{ year: number; result: string }>;
  attendees: Array<{ character: string; minutes: number; said: boolean; attended: boolean; here: boolean; paid: boolean; sameAccount: boolean }>;
  payouts: Array<{ character: string; paid?: string; result?: string }>;
}

/** A new event's attendance: the defaults, the first badge, and a herald still to place. */
export const newAttendance = (): AttendanceFields => ({ herald: { mobile: "commoner", name: "Herald" }, minutes: ATTENDANCE_MINUTES, reward: { kind: "badge", name: "bdg_community_live_event", count: 1 } });

/** The tokens this event may choose: a holiday's currency only when the event names that holiday. */
export const tokensFor = (holiday: string | undefined) => EVENT_TOKEN_OPTIONS.filter((t) => !t.holiday || t.holiday === holiday);

/** One character who came, in words: never their account. */
export function attendeeWords(a: AttendanceView["attendees"][number]): string {
  if (a.paid) return "its account is paid through this character";
  if (a.sameAccount) return "counted once, through another character of the same account";
  if (a.attended) return "attended";
  return a.here ? "here now" : "not long enough";
}

/** What the close did, without the word "closed" the state already says. */
export const resultWords = (result: string | undefined): string => (result ?? "").replace(/^closed: /, "").replace(/^closed and /, "");

/** The state of an event's attendance, in words. */
export function attendanceState(v: Pick<AttendanceView, "state">): string {
  switch (v.state) {
    case "not yet":
      return "Not open yet: it opens when the event begins, once it is approved.";
    case "waiting":
      return "Not opened:";
    case "open":
      return "Open: the herald counts who comes.";
    case "closing":
      return "Ended: the accounts of those who came are still being read.";
    default:
      return "Closed:";
  }
}
