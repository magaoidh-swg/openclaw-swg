/**
 * Prompts on a page (issue #144): the editable text of a prompt, kept as versions with one live
 * pointer, for the Studio's jobs and for each in-game name the runner answers. The built-in text
 * stays in the code that uses it (a job's in the Studio, a name's is its mode's prompt); a version is a
 * person's edit of it, made from a built-in text whose hash it keeps, so the page can say when a
 * release changed the built-in one under it.
 *
 * What a job may do is not in its prompt: the Studio puts a header the service writes above the
 * editable text, and the author role's tools are the limit whatever the text says (principle 1).
 *
 * No I/O here, but for `liveText`, which reads through the store it is handed.
 */
import { createHash } from "node:crypto";
import type { Store, StoredSetting } from "./store.js";

/** The Studio's authoring jobs whose prompt a person can edit. Each in-game name has a slot too: `name:<the name in lower case>`. */
export const PROMPT_SLOTS = ["job:chat", "job:story", "job:arc", "job:review"] as const;
export type PromptSlot = (typeof PROMPT_SLOTS)[number];
/** A name's slot: what the runner's turns for that name work from. It starts as its mode's prompt in roles.ts. */
export const NAME_SLOT = /^name:[a-z][a-z0-9'-]{1,39}$/;
export const nameSlot = (name: string) => `name:${name.trim().toLowerCase()}`;
export const isNameSlot = (v: unknown): v is string => typeof v === "string" && NAME_SLOT.test(v);
export const PROMPT_TEXT_MAX = 8000;
export const PROMPT_WHY_MAX = 300;
/** Most versions kept for one slot. */
export const PROMPT_VERSIONS_MAX = 200;

/** A problem with a prompt version, in a sentence a person can act on. */
export class PromptProblem extends Error {}

export const isSlot = (v: unknown): v is PromptSlot => typeof v === "string" && (PROMPT_SLOTS as readonly string[]).includes(v);

/** The setting that holds the live version of a slot; absent: the built-in one. */
export const liveKey = (slot: string) => `prompt.live.${slot}`;

/** A text's hash, as the Studio makes it too (sha256 of the UTF-8 text, the first 16 hex digits). */
export const promptHash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);

/** A version's text, checked: not empty, not too long, line ends made plain. Throws PromptProblem. */
export function checkPromptText(v: unknown): string {
  if (typeof v !== "string") throw new PromptProblem("text: the prompt's text");
  const text = v.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  if (!text.trim()) throw new PromptProblem("text: the prompt cannot be empty. To use the built-in one, choose Back to the built-in one");
  if (text.length > PROMPT_TEXT_MAX) throw new PromptProblem(`text: at most ${PROMPT_TEXT_MAX.toLocaleString("en-US")} characters (this one has ${text.length.toLocaleString("en-US")})`);
  return text;
}

/** Why it was written: optional, one line. */
export function checkWhy(v: unknown): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string" || v.length > PROMPT_WHY_MAX || /\n/.test(v.trim())) throw new PromptProblem(`why: one line, up to ${PROMPT_WHY_MAX} characters`);
  return v.trim() || undefined;
}

/** The hash of the built-in text a version was made from. */
export function checkBase(v: unknown): string {
  if (typeof v !== "string" || !/^[0-9a-f]{16}$/.test(v)) throw new PromptProblem("base: the hash of the built-in text it was made from (16 hex digits), as the Studio gives it");
  return v;
}

/**
 * The text a run of a slot uses now: the live version's, or none for the built-in one. The only
 * function here that reads, through the store it is handed.
 */
export async function liveText(store: Pick<Store, "settings" | "getPromptVersion">, slot: string): Promise<{ version: number; text: string } | undefined> {
  const live = liveOf(await store.settings(), slot);
  if (!live) return undefined;
  const v = await store.getPromptVersion(slot, live.version);
  return v ? { version: v.version, text: v.text } : undefined;
}

/** The live version of a slot as the settings hold it; undefined: the built-in one. */
export function liveOf(saved: Readonly<Record<string, StoredSetting>>, slot: string): { version: number; by: string; since: string } | undefined {
  const s = saved[liveKey(slot)];
  const n = Number(s?.value);
  return s && Number.isInteger(n) && n > 0 ? { version: n, by: s.by, since: s.updated } : undefined;
}
