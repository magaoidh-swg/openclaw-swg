/**
 * What an object template does, read from the game's own files, and the refusal of a working one (issue #267).
 *
 *   a call that would place an object or give one (world, prop, a draft's story or arc, grant) →
 *     the templates it names (placedTemplates) → each one's .tpf chain read in the game's checkout: the scripts
 *     its object gets, and its shared template's gameObjectType → templateClass (packages/core/world.ts)
 *     → scenery, a container, a sign: it goes on
 *     → working (a terminal, or anything whose scripts bank, sell, give, build characters, travel, craft or grant,
 *       or a script nobody here has read): refused in the role (roles.ts, `more`), for every mode but the developer's
 *     → the files could not be read: refused too, because nothing says it does nothing
 *
 * A given object (grant) is a gift, counted and recorded: of those only a terminal is refused, because a terminal
 * works from an inventory too (the blue frog is the character builder terminal).
 *
 * The bridge creates what it is asked to with its template's scripts attached (gm_bridge.java `world`,
 * gm_bridge_player.java `doProp`), and gm.gm_prop lets the template's own menu run (gm_prop.java:49-55): this check
 * is the only lock until the bridge detaches them.
 */
import { templateClass, workingRefusal, type TemplateFacts, type TemplateRead } from "../../packages/core/world.js";
import { PROP_TEMPLATE } from "./bridge.js";

const GAME = "dsrc/sku.0/sys.server/compiled/game";
const SHARED = "dsrc/sku.0/sys.shared/compiled/game";
/** Templates are a few bases deep (terminal_bank → base_terminal → tangible_base → base_object). */
const DEPTH = 12;
const KEEP_MS = 10 * 60_000;
/** What grant kind=frog creates (gm_bridge_player.java, grant "frog"). */
export const BUILDER_TEMPLATE = "object/tangible/terminal/terminal_character_builder.iff";
const TEMPLATE_PATH = /^object\/[a-z0-9_/]{1,150}\.iff$/;

/** The lines of one .tpf that say what its object does. */
export interface TpfLines {
  /** It is a template at all: it has a @class line. */
  isTemplate: boolean;
  base?: string;
  /** Its scripts line: `add` for `scripts = +[…]`, which keeps its base's scripts; `scripts = […]` replaces them. */
  scripts?: { add: boolean; list: string[] };
  shared?: string;
  type?: string;
  /** Its moveFlags line (issue #557): `add` for `moveFlags = +[…]`, which keeps its base's flags. */
  moveFlags?: { add: boolean; list: string[] };
  /** Its objvars set noTrade (to anything but 0). */
  noTrade?: boolean;
}

/** One .tpf, read. */
export function readTpf(text: string): TpfLines {
  const clean = text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
  const s = /^[ \t]*scripts[ \t]*(=[ \t]*\+|\+[ \t]*=|=)[ \t]*\[([^\]]*)\]/m.exec(clean);
  const out: TpfLines = { isTemplate: /^@class[ \t]/m.test(clean) };
  const base = /^@base[ \t]+(\S+)/m.exec(clean)?.[1];
  if (base) out.base = base;
  if (s) out.scripts = { add: (s[1] ?? "").includes("+"), list: [...(s[2] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "") };
  const shared = /^[ \t]*sharedTemplate[ \t]*=[ \t]*"([^"]*)"/m.exec(clean)?.[1];
  if (shared) out.shared = shared;
  const type = /^[ \t]*gameObjectType[ \t]*=[ \t]*(GOT_[A-Za-z0-9_]+)/m.exec(clean)?.[1];
  if (type) out.type = type;
  const moves = /^[ \t]*moveFlags[ \t]*(=[ \t]*\+|\+[ \t]*=|=)[ \t]*\[([^\]]*)\]/m.exec(clean);
  if (moves) out.moveFlags = { add: (moves[1] ?? "").includes("+"), list: (moves[2] ?? "").split(",").map((f) => f.trim()).filter((f) => /^MF_[A-Za-z]+$/.test(f)) };
  if (/"noTrade"[ \t]*=[ \t]*(?!0\b)\d/.test(clean)) out.noTrade = true;
  return out;
}

/** The moveFlags of a chain read from the template up: the first file's that sets them, with its bases' while it adds. */
export function chainMoveFlags(chain: readonly TpfLines[]): string[] | undefined {
  const out: string[] = [];
  let seen = false;
  for (const f of chain) {
    if (!f.moveFlags) continue;
    seen = true;
    out.push(...f.moveFlags.list);
    if (!f.moveFlags.add) break;
  }
  return seen ? [...new Set(out)] : undefined;
}

const tpf = (root: string, iff: string) => `${root}/${iff.replace(/\.iff$/, "")}.tpf`;

/** The server's and the shared templates' roots, under the game's main folder. */
export const TEMPLATE_ROOTS = { server: GAME, shared: SHARED } as const;

/**
 * The chain of one template under one root, from the template up its @base lines: each file's lines, or why it
 * stopped. `file` reads a path under the game's main folder; undefined when it cannot.
 */
export async function tpfChain(file: (relative: string) => Promise<string | undefined>, root: string, first: string): Promise<TpfLines[] | string> {
  const out: TpfLines[] = [];
  let next: string | undefined = first;
  while (next) {
    if (out.length >= DEPTH) return `${first} has more than ${DEPTH} bases`;
    if (!TEMPLATE_PATH.test(next)) return `${next} is not a template path`;
    const text = await file(tpf(root, next));
    if (text === undefined) return out.length ? `its base ${next} could not be read` : `the game has no readable template ${next}`;
    const lines = readTpf(text);
    if (!lines.isTemplate) return `${next} is not a template the service can read`;
    out.push(lines);
    next = lines.base;
  }
  return out;
}

/** What a chain says its object does: the scripts it gets, each file's up to one that replaces its base's. */
export function chainScripts(chain: readonly TpfLines[]): string[] {
  const scripts: string[] = [];
  for (const f of chain) {
    if (!f.scripts) continue;
    scripts.push(...f.scripts.list);
    if (!f.scripts.add) break;
  }
  return scripts;
}

export interface TemplateReaderDeps {
  /** An exec in the cluster container, as the game master has it. */
  exec: (cmd: string[], opts: { allowFail?: boolean }, signal?: AbortSignal) => Promise<{ code: number; stdout: string }>;
  /** A path under the game's main folder, as the cluster container sees it. Unset: nothing can be read. */
  mainPath?: (relative: string) => string;
  now?: () => number;
}

/** Reads what a template does, kept for a few minutes. Never throws. */
export function createTemplateReader(d: TemplateReaderDeps): (template: string, signal?: AbortSignal) => Promise<TemplateRead> {
  const kept = new Map<string, { at: number; read: TemplateRead }>();
  const now = d.now ?? (() => Date.now());

  async function file(relative: string, signal?: AbortSignal): Promise<string | undefined> {
    if (!d.mainPath) return undefined;
    const r = await d.exec(["cat", "--", d.mainPath(relative)], { allowFail: true }, signal);
    return r.code === 0 ? r.stdout : undefined;
  }

  const chain = (root: string, first: string, signal?: AbortSignal) => tpfChain((relative) => file(relative, signal), root, first);

  async function facts(template: string, signal?: AbortSignal): Promise<TemplateFacts | string> {
    if (!d.mainPath) return "this server cannot read the game's files";
    const server = await chain(GAME, template, signal);
    if (typeof server === "string") return server;
    // the scripts its object gets: each file's, up to one that replaces its base's
    const scripts = chainScripts(server);
    const shared = server.find((f) => f.shared)?.shared;
    if (!shared) return { scripts };
    const look = await chain(SHARED, shared, signal);
    if (typeof look === "string") return `its shared template: ${look}`;
    const type = look.find((f) => f.type)?.type;
    return type ? { scripts, type } : { scripts };
  }

  return async (template, signal) => {
    const t = template.trim();
    const hit = kept.get(t);
    if (hit && now() - hit.at < KEEP_MS) return hit.read;
    let read: TemplateRead;
    try {
      const f = await facts(t, signal);
      read = typeof f === "string" ? { class: "unread", why: f } : templateClass(f);
    } catch (e) {
      read = { class: "unread", why: `the game could not be asked (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})` };
    }
    // a read that failed is tried again next time: the game may be back
    if (read.class !== "unread") kept.set(t, { at: now(), read });
    return read;
  };
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Every object template in a draft's structured fields: a story's things to find, an arc's world objects. */
function templatesIn(value: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 12 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    for (const v of value) templatesIn(v, depth + 1, out);
    return out;
  }
  for (const [key, v] of Object.entries(value)) {
    if (key === "template" && text(v).startsWith("object/")) out.push(text(v));
    else templatesIn(v, depth + 1, out);
  }
  return out;
}

/** The templates a call would put into the world: world place of an object, a prop, a draft's story or arc. */
export function placedTemplates(tool: string, args: Record<string, unknown>): string[] {
  if (tool === "world") return args.action === "place" && args.kind === "object" && text(args.template) ? [text(args.template)] : [];
  // the crate a prop is by default is this server's own choice: read, and it does nothing (packages/core/world.ts)
  if (tool === "prop") return text(args.template) && text(args.template) !== PROP_TEMPLATE ? [text(args.template)] : [];
  if (tool === "draft") {
    let data: unknown = args.data;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch {
        return []; // the draft's own check says what is wrong with it
      }
    }
    return [...new Set(templatesIn(data))];
  }
  return [];
}

/**
 * Why this call would put a working object into the world or into an inventory; undefined when it would not. Asked
 * by the role's rules for every mode but the developer's. `classOf` unset: nothing can be read, and a placement is refused.
 */
export async function workingObjects(tool: string, args: Record<string, unknown>, classOf?: (template: string, signal?: AbortSignal) => Promise<TemplateRead>, signal?: AbortSignal): Promise<string | undefined> {
  const read = (t: string): Promise<TemplateRead> => (classOf ? classOf(t, signal).catch((e: unknown) => ({ class: "unread" as const, why: e instanceof Error ? e.message : String(e) })) : Promise.resolve({ class: "unread" as const, why: "this server cannot read the game's files" }));
  if (tool === "grant") {
    if (args.kind === "frog") return `the blue frog is the character builder terminal (${BUILDER_TEMPLATE}), which hands out items, skills and credits to whoever uses it: only the developer's mode gives one, and no approval changes that`;
    const name = text(args.name);
    if (args.kind !== "template" || !name) return undefined;
    const r = await read(name);
    // a gift is counted and recorded; a terminal is a door that stays open for whoever holds it
    if (r.class !== "unread" && r.terminal) return `${name} is ${r.what}, which works from an inventory too: only the developer's mode gives one, and no approval changes that`;
    if (r.class === "unread" && /\/terminal\//.test(name)) return `${name} is under object/tangible/terminal/, and what it does could not be read from the game's files (${r.why}): a terminal is given by the developer's mode only, and nothing was done`;
    return undefined;
  }
  for (const t of placedTemplates(tool, args)) {
    const r = await read(t);
    if (r.class === "unread") return `what ${t} does could not be read from the game's files (${r.why}): an object is placed only when its files say it does nothing (scenery, a container, a sign), so nothing was done`;
    if (r.class === "working") return workingRefusal(t, r);
  }
  return undefined;
}
