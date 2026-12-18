import type { ContentKind } from "@/lib/api";
import { wouldHaveSaid } from "@/lib/voice-lines";
import { KINDS } from "@/lib/words";
export function when(ts: string | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function ago(ts: string | undefined): string {
  if (!ts) return "";
  const s = Math.round((Date.now() - new Date(ts).getTime()) / 1000);
  if (!Number.isFinite(s)) return "";
  if (s < 90) return `${Math.max(s, 0)} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** A number as a person reads it: 12,000. */
export const num = (n: number): string => Math.round(n).toLocaleString("en-US");

/** What a gift is, in a few words: "9,000 credits", "2,000 quest_combat xp", "item_x x2", "buff burstRun". */
export function giftText(g: { kind: string; name?: string; amount: number }): string {
  if (g.kind === "credits") return `${num(g.amount)} credits`;
  if (g.kind === "xp") return `${num(g.amount)} ${g.name ?? ""} xp`.replace(/  +/g, " ");
  if (g.kind === "frog") return "the builder terminal";
  const what = g.kind === "static_item" || g.kind === "template" ? (g.name ?? g.kind) : `${g.kind} ${g.name ?? ""}`.trim();
  return g.amount > 1 ? `${what} x${num(g.amount)}` : what;
}

export function pretty(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

/** A short reading of one stored game event. */
export function eventText(raw: string, hasScene: boolean): string {
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const parts: string[] = [];
    // a player's survey (bridge 2): the type, and the best spot of the survey's grid
    if (v.type === "survey") {
      const density = typeof v.density === "number" ? ` · best ${Math.round(v.density * 100)} %` : "";
      const at = typeof v.x === "number" && typeof v.z === "number" ? ` at ${Math.round(v.x)}, ${Math.round(v.z)}` : "";
      return `surveyed ${typeof v.resource === "string" && v.resource ? v.resource : "a resource"}${density}${at}${typeof v.scene === "string" ? ` on ${v.scene}` : ""}`;
    }
    for (const k of ["kind", "who", "text", "detail", "id", "scene"]) {
      if (v[k] === undefined || (k === "scene" && hasScene)) continue;
      parts.push(k === "kind" || k === "text" || k === "detail" ? String(v[k]) : `${k}=${String(v[k])}`);
    }
    // a character's line the game would not say (#446): kept with the event, shown after why
    const kept = wouldHaveSaid(v.line);
    if (kept) parts.push(kept);
    if (v.ok === false) parts.push("FAILED");
    return parts.join(" · ");
  } catch {
    return raw;
  }
}

/** What a kind of lore entry is called on a page: "cast" is a character, "event" a server event. */
export const kindLabel = (kind: string) => (kind in KINDS ? KINDS[kind as ContentKind].label : kind.replace(/_/g, " "));

/** Who wrote a lore entry, as a page says it: "human" is a person, "ai" the Writer; a name stays as it is. */
export const authorWord = (author: string) => (author === "human" ? "a person" : author === "ai" ? "the Writer" : author);
