/**
 * The game's countdown bar (issue #396): what the bridge answers `narrate how=timer` and `timer_close`, read into a
 * sentence an agent acts on. The answers are exactly those of docs/design/gm-bridge-protocol.md ("The countdown bar");
 * anything else is shown as the game said it, never guessed at.
 *
 * Pure: no I/O. gm.ts sends the calls and adds the sentence to what the tool answers.
 */

/** A bar that was open and was closed (or found gone) before this one opened: the answer's ` (closed page=<old>)` part. */
export interface Replaced {
  page: string;
  how: "closed" | "gone";
}

export type TimerAnswer =
  | { kind: "shown"; page: string; seconds: number; left: number; replaced?: Replaced }
  | { kind: "not_opened"; replaced?: Replaced }
  | { kind: "stuck"; page: string }
  | { kind: "refused"; text: string }
  | { kind: "unknown"; text: string };

export type CloseAnswer =
  | { kind: "closed"; page: string }
  | { kind: "gone"; page: string }
  | { kind: "none" }
  | { kind: "other_open"; page: string; open: string }
  | { kind: "no_client"; page: string }
  | { kind: "refused"; text: string }
  | { kind: "unknown"; text: string };

/** The refusals the bridge words for a timer's or a close's arguments: the service checks them first, so one is rare. */
const ARGUMENT_REFUSALS = [
  /^text: 1 to 200 characters for timer$/,
  /^seconds: 1 to 3600 \(the bar's whole time\)$/,
  /^elapsed: 0 to seconds - 1 \(the time already gone\)$/,
  /^how: message, box, comm, mail or timer$/,
  /^page: the page id narrate how=timer answered, or leave it out$/,
];

const SUFFIX = / \((closed|gone) page=([0-9]{1,10})\)$/;

function suffixOf(text: string): { rest: string; replaced?: Replaced } {
  const m = SUFFIX.exec(text);
  if (!m) return { rest: text };
  return { rest: text.slice(0, m.index), replaced: { page: m[2] ?? "", how: m[1] === "closed" ? "closed" : "gone" } };
}

/** What `narrate how=timer` answered: `ok` and `detail` of its result event. */
export function readTimer(ok: boolean, detail: string): TimerAnswer {
  const text = detail.trim();
  const { rest, replaced } = suffixOf(text);
  if (ok) {
    const m = /^timer shown page=([0-9]{1,10}) seconds=([0-9]{1,4}) left=([0-9]{1,4})$/.exec(rest);
    if (m) return { kind: "shown", page: m[1] ?? "", seconds: Number(m[2]), left: Number(m[3]), ...(replaced ? { replaced } : {}) };
    return { kind: "unknown", text };
  }
  if (rest === "the bar could not be opened") return { kind: "not_opened", ...(replaced ? { replaced } : {}) };
  const stuck = /^the open bar \(page=([0-9]{1,10})\) could not be closed; no new bar$/.exec(text);
  if (stuck) return { kind: "stuck", page: stuck[1] ?? "" };
  if (ARGUMENT_REFUSALS.some((r) => r.test(text))) return { kind: "refused", text };
  return { kind: "unknown", text };
}

/** What `timer_close` answered: `ok` and `detail` of its result event. */
export function readClose(ok: boolean, detail: string): CloseAnswer {
  const text = detail.trim();
  if (ok) {
    if (text === "no bar open") return { kind: "none" };
    const m = /^(closed|gone) page=([0-9]{1,10})$/.exec(text);
    if (m) return { kind: m[1] === "closed" ? "closed" : "gone", page: m[2] ?? "" };
    return { kind: "unknown", text };
  }
  const other = /^page ([0-9]{1,10}) is not the open bar \(page=([0-9]{1,10})\); left open$/.exec(text);
  if (other) return { kind: "other_open", page: other[1] ?? "", open: other[2] ?? "" };
  const client = /^page ([0-9]{1,10}) could not be closed \(the player's client is not connected\); still the open bar$/.exec(text);
  if (client) return { kind: "no_client", page: client[1] ?? "" };
  if (ARGUMENT_REFUSALS.some((r) => r.test(text))) return { kind: "refused", text };
  return { kind: "unknown", text };
}

const replacedText = (r: Replaced | undefined): string =>
  !r ? "" : r.how === "closed" ? ` The bar that was open (page ${r.page}) was closed first: a player has one bar.` : ` The bar that was open (page ${r.page}) was already gone.`;

/** One sentence for the agent: what the player sees now, and what to do next. */
export function timerSentence(a: TimerAnswer, player: string): string {
  switch (a.kind) {
    case "shown":
      return `the bar is up for ${player}: page ${a.page}, ${a.seconds} s in all, ${a.left} s left. The game closes it at zero; close it sooner with narrate how=timer_close page=${a.page}. It is not shown again after a logout: show it again at their next login with elapsed.${replacedText(a.replaced)}`;
    case "not_opened":
      return `NO bar: the game could not open it for ${player} (the window is gone or their client is not connected).${replacedText(a.replaced)}`;
    case "stuck":
      return `NO new bar: the bar that is open (page ${a.page}) could not be closed (${player}'s client is not connected); the next timer or timer_close tries again`;
    case "refused":
      return `NO bar: the game refused it: ${a.text}`;
    case "unknown":
      return `the game answered in words this server does not know, so nothing is said of the bar: ${a.text || "(nothing)"}`;
  }
}

export function closeSentence(a: CloseAnswer, player: string): string {
  switch (a.kind) {
    case "closed":
      return `the bar (page ${a.page}) is closed for ${player}`;
    case "gone":
      return `the bar (page ${a.page}) was already gone: the game drops a player's windows at logout`;
    case "none":
      return `${player} has no bar open: nothing was closed`;
    case "other_open":
      return `NOT closed: page ${a.page} is not ${player}'s open bar, which is page ${a.open}; that bar was left open`;
    case "no_client":
      return `NOT closed: ${player}'s client is not connected, and page ${a.page} is still their open bar; try again`;
    case "refused":
      return `NOT closed: the game refused it: ${a.text}`;
    case "unknown":
      return `the game answered in words this server does not know, so nothing is said of the bar: ${a.text || "(nothing)"}`;
  }
}
