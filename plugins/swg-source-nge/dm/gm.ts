// Game-master verbs over the agent bridge (openclaw-swg #29, #34): grant, act on
// a player, spawn, undo, journal, tells, the QA tool passthrough.
//
// The server side is script.magaoidh.agent in the magaoidh dsrc fork
// (swg-ops docs/nge-agent-bridge-protocol.md). These functions only shape
// requests, apply the plugin's guards and keep the journal; the driver
// (server.ts) carries the calls.

import {
  formatEvent,
  formatJournalEntry,
  GRANT_ITEM_MAX,
  GRANT_KINDS,
  isNamed,
  ITEM_GRANTS,
  ITEM_NAME,
  PLAYER_ACTIONS,
  playerArg,
  SCENE,
  SPAWN_MAX,
  splitTell,
  undoTarget,
  UNDOABLE_GRANTS,
  type AgentEvent,
  type BridgeMethod,
  type BridgeReply,
  type GrantKind,
  type JournalEntry,
} from "./bridge.js";
import { Refusal } from "./parse.js";

/** Entries kept in memory; the oldest go first. */
export const JOURNAL_MAX = 500;

export interface GmSettings {
  protectedCharacters: readonly string[];
  staffCharacters: readonly string[];
  agentChatName: string;
  /** Item grants above this count need confirmed_by_owner. */
  bulkCount: number;
  /** Credit grants above this amount need confirmed_by_owner. */
  creditsCap: number;
  resultWaitMs: number;
}

export interface GmDeps {
  settings: GmSettings;
  iso: () => string;
  /** One bridge call: the request id and the parsed one-line reply (OK or ERROR). */
  bridge: (method: BridgeMethod, params: Record<string, string | number | undefined>, signal?: AbortSignal) => Promise<BridgeReply>;
  /** Wait for the `result` event with this id; undefined when none arrives in time. */
  waitResult: (id: string, timeoutMs: number, signal?: AbortSignal) => Promise<AgentEvent | undefined>;
  /** Look the `result` event with this id up in the whole events file (late results). */
  findResult: (id: string, signal?: AbortSignal) => Promise<AgentEvent | undefined>;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function wholeIn(v: unknown, what: string, min: number, max: number, fallback?: number): number {
  if (v === undefined || v === null) {
    if (fallback === undefined) throw new Refusal(`${what} is required`);
    return fallback;
  }
  const n = num(v);
  if (n === undefined || !Number.isInteger(n) || n < min || n > max) throw new Refusal(`${what} must be a whole number from ${min} to ${max}`);
  return n;
}

function coord(v: unknown, what: string, fallback?: number): number {
  if (v === undefined || v === null) {
    if (fallback === undefined) throw new Refusal(`warp needs ${what}`);
    return fallback;
  }
  const n = num(v);
  if (n === undefined || Math.abs(n) > 16_384) throw new Refusal(`${what} must be a number within ±16384`);
  return Math.round(n * 100) / 100;
}

export function createGm(d: GmDeps) {
  const journal: JournalEntry[] = [];
  const s = d.settings;

  function record(entry: JournalEntry): JournalEntry {
    journal.push(entry);
    while (journal.length > JOURNAL_MAX) journal.shift();
    return entry;
  }

  function guardProtected(player: string, confirmed: unknown, what: string): void {
    if (isNamed(s.protectedCharacters, player) && confirmed !== true) {
      throw new Refusal(`${player} is a protected character: ${what} needs confirmed_by_owner=true (ask the owner first and say exactly what it does)`);
    }
  }

  /** The reply must be OK; an ERROR means nothing was done. */
  function accepted(method: string, reply: BridgeReply): void {
    if (!reply.ok) throw new Refusal(`the bridge refused ${method}: ${reply.text || "no reason given"}`, 4);
  }

  function applyResult(entry: JournalEntry, ev: AgentEvent | undefined): void {
    if (!ev) return;
    entry.ok = ev.ok !== false;
    if (ev.objects?.length) entry.objects = ev.objects;
  }

  /** Send an async verb, wait for its result, journal it, describe it. */
  async function asyncVerb(
    method: BridgeMethod,
    params: Record<string, string | number | undefined>,
    entry: Omit<JournalEntry, "t" | "id">,
    signal?: AbortSignal,
  ): Promise<string> {
    const reply = await d.bridge(method, params, signal);
    accepted(method, reply);
    const e = record({ t: d.iso(), id: reply.id, ...entry });
    const ev = await d.waitResult(reply.id, s.resultWaitMs, signal);
    applyResult(e, ev);
    const lines = [`${method} ${reply.id} accepted: ${entry.detail}`];
    if (ev) lines.push(`result: ${formatEvent(ev)}`);
    else {
      lines.push(
        `no result within ${Math.round(s.resultWaitMs / 1000)} s; it may still arrive (nge_events types=result, nge_journal).` +
          (entry.undoable ? " nge_undo looks the objects up in the events file when it runs." : ""),
      );
    }
    if (entry.undoable) lines.push(e.ok === false ? "journalled (failed, nothing to undo)" : `journalled; undo with nge_undo id=${reply.id}`);
    else lines.push("journalled (not undoable)");
    return lines.join("\n");
  }

  /** Send text as tells from agentChatName, split at the 512-character limit. Not journalled. */
  async function sendTell(to: unknown, text: unknown, signal?: AbortSignal): Promise<{ to: string; parts: string[]; ids: string[] }> {
    const name = playerArg(to, "to");
    if (typeof text !== "string" || !text.trim()) throw new Refusal("text is required");
    const parts = splitTell(text);
    const ids: string[] = [];
    for (const part of parts) {
      const reply = await d.bridge("tell", { from: s.agentChatName, to: name, text: part }, signal);
      accepted("tell", reply);
      ids.push(reply.id);
    }
    return { to: name, parts, ids };
  }

  return {
    journalEntries: (): readonly JournalEntry[] => journal,

    async grant(p: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
      const player = playerArg(p.player);
      const kind = p.kind;
      if (typeof kind !== "string" || !(GRANT_KINDS as readonly string[]).includes(kind)) {
        throw new Refusal(`kind must be one of ${GRANT_KINDS.join(", ")}`);
      }
      const k = kind as GrantKind;
      let name: string | undefined;
      if (k !== "frog" && k !== "credits") {
        if (typeof p.name !== "string" || !ITEM_NAME.test(p.name.trim())) {
          throw new Refusal(`kind=${k} needs name: ${k === "template" ? "an object template path (object/…/x.iff)" : k === "xp" ? "the xp type" : `the ${k} name`} (letters, digits, _ . / : -); find names with nge_catalog`);
        }
        name = p.name.trim();
      }
      const confirmed = p.confirmed_by_owner === true;
      let count: number | undefined;
      if (k === "credits") {
        count = wholeIn(p.count, "count (the number of credits)", 1, 2_000_000_000);
        if (count > s.creditsCap && !confirmed) {
          throw new Refusal(`${count} credits is above the cap of ${s.creditsCap}: needs confirmed_by_owner=true (ask the owner first)`);
        }
      } else if (k === "xp") {
        count = wholeIn(p.count, "count (the amount of xp)", 1, 100_000_000);
      } else if ((ITEM_GRANTS as readonly string[]).includes(k)) {
        count = wholeIn(p.count, "count", 1, GRANT_ITEM_MAX, 1);
        if (count > s.bulkCount && !confirmed) {
          throw new Refusal(`${count} objects is a bulk grant (more than ${s.bulkCount}): needs confirmed_by_owner=true (ask the owner first)`);
        }
      }
      guardProtected(player, confirmed, `a grant to ${player}`);
      const undoable = (UNDOABLE_GRANTS as readonly string[]).includes(k);
      const detail = `${k}${name ? ` ${name}` : ""}${count !== undefined ? ` x${count}` : ""} to ${player}`;
      return asyncVerb("grant", { player, kind: k, name, count }, { tool: "grant", player, detail, undoable }, signal);
    },

    async player(p: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
      const player = playerArg(p.player);
      const action = p.action;
      if (typeof action !== "string" || !(PLAYER_ACTIONS as readonly string[]).includes(action)) {
        throw new Refusal(`action must be one of ${PLAYER_ACTIONS.join(", ")}`);
      }
      const params: Record<string, string | number | undefined> = { player, action };
      let detail = `${action} ${player}`;
      if (action === "warp") {
        if (typeof p.scene !== "string" || !SCENE.test(p.scene.trim())) throw new Refusal("warp needs scene, e.g. tatooine (lower case)");
        params.scene = p.scene.trim();
        params.x = coord(p.x, "x");
        params.y = coord(p.y, "y", 0);
        params.z = coord(p.z, "z");
        detail += ` to ${params.scene} ${params.x} ${params.y} ${params.z}`;
      }
      guardProtected(player, p.confirmed_by_owner, `${action} on ${player}`);
      return asyncVerb("act", params, { tool: "player", player, detail, undoable: false }, signal);
    },

    async spawn(p: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
      const player = playerArg(p.player);
      if (typeof p.mobile !== "string" || !ITEM_NAME.test(p.mobile.trim())) {
        throw new Refusal("mobile: a creature name from creatures.tab (nge_catalog kind=creature)");
      }
      const mobile = p.mobile.trim();
      const count = wholeIn(p.count, "count", 1, SPAWN_MAX, 1);
      const radius = wholeIn(p.radius, "radius (m)", 1, 200, 15);
      const level = p.level === undefined || p.level === null ? undefined : wholeIn(p.level, "level", 1, 90);
      guardProtected(player, p.confirmed_by_owner, `a spawn at ${player}`);
      const detail = `${count} x ${mobile} within ${radius} m of ${player}${level ? ` at level ${level}` : ""}`;
      return asyncVerb("spawn", { player, mobile, count, radius, level }, { tool: "spawn", player, detail, undoable: true }, signal);
    },

    async undo(id: unknown, signal?: AbortSignal): Promise<string> {
      const wanted = typeof id === "string" && id.trim() ? id.trim() : undefined;
      if (wanted) {
        const entry = journal.find((e) => e.id === wanted);
        if (!entry) return `nothing to undo: ${wanted} is not in this session's journal (it lives in memory and starts empty when the gateway restarts)`;
        if (!entry.undoable) {
          return `${wanted} (${entry.tool} ${entry.detail}) is not undoable: credits, skills, xp, buffs, player actions, tells and QA tool commands have no inverse. Reverse it by hand if needed.`;
        }
      }
      const target = undoTarget(journal, wanted);
      if (!target) return "nothing to undo: no journalled grant or spawn that has not been undone";
      if (!target.objects?.length) {
        applyResult(target, await d.findResult(target.id, signal));
      }
      if (target.ok === false) return `${target.id} failed on the server; nothing to undo`;
      if (!target.objects?.length) {
        return `cannot undo ${target.id} yet: no result with object ids has arrived for it (nge_events types=result). Try again shortly.`;
      }
      const oids = target.objects.join(",");
      return asyncVerb("destroy", { oids }, { tool: "undo", player: target.player, detail: `destroy ${oids} (${target.detail})`, undoable: false, undoes: target.id }, signal);
    },

    async history(limit: unknown, signal?: AbortSignal): Promise<string> {
      const n = Math.min(Math.max(1, Math.floor(num(limit) ?? 20)), 200);
      const recent = journal.slice(-n);
      if (!recent.length) return "the journal is empty (it lives in memory and starts empty when the gateway restarts)";
      for (const e of recent) {
        if (e.ok === undefined && e.tool !== "tell") applyResult(e, await d.findResult(e.id, signal));
      }
      return recent.map(formatJournalEntry).join("\n");
    },

    sendTell,

    async tell(to: unknown, text: unknown, signal?: AbortSignal): Promise<string> {
      const r = await sendTell(to, text, signal);
      record({ t: d.iso(), id: r.ids[0] ?? "-", tool: "tell", player: r.to, detail: `${r.parts.length} tell(s) from ${s.agentChatName}`, ok: true, undoable: false });
      return `sent ${r.parts.length} tell(s) to ${r.to} from ${s.agentChatName}`;
    },

    async qatool(p: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
      const player = playerArg(p.player);
      if (!s.staffCharacters.length) {
        throw new Refusal("nge_qatool is off: config staffCharacters is empty (the characters it may run /qatool as)");
      }
      if (!isNamed(s.staffCharacters, player)) {
        throw new Refusal(`${player} is not in config staffCharacters (${s.staffCharacters.join(", ")}); nge_qatool runs only as a listed staff character`);
      }
      const command = typeof p.command === "string" ? p.command.trim().replace(/^\/?qatool\s+/i, "") : "";
      if (!command) throw new Refusal("command: the /qatool subcommand and its arguments, e.g. `heal`");
      if (/[\r\n]/.test(command)) throw new Refusal("command must be one line");
      if (command.length > 500) throw new Refusal("command is longer than 500 characters");
      return asyncVerb("qatool", { player, command }, { tool: "qatool", player, detail: `/qatool ${command}`, undoable: false }, signal);
    },
  };
}

export type Gm = ReturnType<typeof createGm>;
