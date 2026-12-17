/**
 * A made-up Core3 server for the tests: the container's answers to what the driver runs in it (the
 * eval hand-over through files, the console line, the journal, the script checks), and the fork's
 * game master module as far as the typed tools call it (`inspect`, `_give`, `_move`, `_revive`,
 * `_spawn`, `_list`, `_sweep`). Every name is made up. It plays the console by reading the snippet
 * the driver wrote and answering what the real module would return, into the result file.
 */
import type { ExecReply, FakeContainer } from "../../packages/docker-engine/fake-docker.js";

export interface Character {
  zone: string;
  x: number;
  y: number;
  /** Set when the character is inside a building or a ship. */
  parent?: string;
  level?: number;
  cash: number;
  dead?: boolean;
  items: string[];
}

export interface MadeUpCore3 {
  /** Who is in the world, by first name as the game spells it. */
  online: Map<string, Character>;
  /** Files under the server's scripts, relative to scripts/ (object templates). */
  scripts: Set<string>;
  /** The mobile templates the scripts name. */
  mobiles: Set<string>;
  /** The creatures spawned, by tag, with the event they were kept under. */
  spawned: Map<string, { event: string; template: string; zone: string; x: number; y: number }>;
  /** Every console line sent, in order. */
  console: string[];
  /** Every snippet the driver handed over, in order. */
  snippets: string[];
  /** The journal file's lines. */
  journal: string[];
  /** Override files installed. */
  overrides: Map<string, string>;
  /** The planets this server has loaded (isZoneEnabled). */
  zones: Set<string>;
  /**
   * What the module does with a move's zone: "moves" it (magaoidh-swg/swgemu-Core3#118), "refuses" the field as an
   * older module may (bad_argument), or "ignores" it and moves on the planet the character is on.
   */
  zoneMoves: "moves" | "refuses" | "ignores";
  container: (extra?: Partial<FakeContainer>) => FakeContainer;
}

/** A Lua string literal as the driver writes it (gm.ts, `luaString`), read back. */
const lua = (s: string) => JSON.parse(s) as string;

export function madeUpCore3(o: { consoleCommand?: string; evalDir?: string } = {}): MadeUpCore3 {
  const consoleCommand = o.consoleCommand ?? "send-console";
  const evalDir = o.evalDir ?? "/tmp/gm-eval";
  const files = new Map<string, string>();
  const game: MadeUpCore3 = {
    online: new Map(),
    scripts: new Set(),
    mobiles: new Set(),
    spawned: new Map(),
    console: [],
    snippets: [],
    journal: [],
    overrides: new Map(),
    zones: new Set(["tatooine", "naboo"]),
    zoneMoves: "moves",
    container: (extra = {}) => ({ status: "running", startedAt: "2026-12-11T00:00:00.123456789Z", restarts: 0, image: "made-up/core3:1", onExec, ...extra }),
  };
  let tags = 0;

  const who = (name: string) => [...game.online.entries()].find(([n]) => n.toLowerCase() === name.toLowerCase());

  /** What the module answers for one snippet: the table the snippet returns. */
  function answer(code: string): unknown {
    const insp = /^return inspect\(("(?:[^"\\]|\\.)*"), \d\)$/.exec(code);
    if (insp) {
      const found = who(lua(insp[1]!));
      if (!found) return undefined;
      const [name, c] = found;
      return { name, first_name: name, zone: c.zone, x: c.x, y: c.y, z: 5, ...(c.parent ? { parent_id: c.parent } : {}), level: c.level ?? 30, cash: c.cash, bank: 0, dead: c.dead === true, in_combat: false, ham: [{ value: 900, max: 1000 }] };
    }
    const player = /player = ("(?:[^"\\]|\\.)*")/.exec(code)?.[1];
    const target = player ? who(lua(player)) : undefined;
    if (/:_give\(/.test(code)) {
      if (!target) return { ok: false, error: "player_not_loaded", name: player ? lua(player) : "" };
      const credits = /credits = (\d+)/.exec(code);
      if (credits) {
        const previous = target[1].cash;
        target[1].cash += Number(credits[1]);
        return { ok: true, action: "give", credits: Number(credits[1]), previous };
      }
      const template = lua(/template = ("(?:[^"\\]|\\.)*")/.exec(code)![1]!);
      const count = Number(/for i = 1, (\d+) do/.exec(code)?.[1] ?? 1);
      for (let i = 0; i < count; i++) target[1].items.push(template);
      return { ok: true, action: "give", items: Array.from({ length: count }, (_, i) => String(9000 + i)) };
    }
    if (/:_revive\(/.test(code)) {
      if (!target) return { ok: false, error: "player_not_loaded" };
      target[1].dead = false;
      return { ok: true, action: "revive" };
    }
    if (/:_move\(/.test(code)) {
      if (!target) return { ok: false, error: "player_not_loaded" };
      const zoneArg = /zone = ("(?:[^"\\]|\\.)*")/.exec(code)?.[1];
      const dry = /dry = true/.test(code);
      // the module of magaoidh-swg/swgemu-Core3#118 (game_master.lua, cross_zone and _move), or an older one
      let zone = zoneArg && game.zoneMoves !== "ignores" ? lua(zoneArg) : undefined;
      if (zone !== undefined && game.zoneMoves === "refuses") return { ok: false, error: "bad_argument", field: "zone", action: "move" };
      if (zone !== undefined && (!/^[A-Za-z0-9_]+$/.test(zone) || zone.includes("space"))) return { ok: false, error: "bad_argument", field: "zone", action: "move" };
      if (zone === target[1].zone) zone = undefined;
      if (zone !== undefined && !game.zones.has(zone)) return { ok: false, error: "zone_not_loaded", zone, action: "move" };
      const from = target[1].zone;
      const x = Number(/x = (-?[\d.]+)/.exec(code)![1]);
      const y = Number(/y = (-?[\d.]+)/.exec(code)![1]);
      if (dry) return { ok: true, dry: true, action: "move", target: { x, y, z: 5, parent: 0 }, ...(zone ? { zone, from } : {}) };
      target[1].x = x;
      target[1].y = y;
      target[1].parent = undefined;
      if (zone) target[1].zone = zone;
      return { ok: true, action: "move", ...(zone ? { zone, from } : {}) };
    }
    const event = /event = ("(?:[^"\\]|\\.)*")/.exec(code)?.[1];
    if (/:_spawn\(/.test(code)) {
      const template = lua(/template = ("(?:[^"\\]|\\.)*")/.exec(code)![1]!);
      const zone = lua(/zone = ("(?:[^"\\]|\\.)*")/.exec(code)![1]!);
      const points = [...code.matchAll(/\{x = (-?[\d.]+), y = (-?[\d.]+), heading = [\d.]+\}/g)];
      const out: string[] = [];
      for (const p of points) {
        const tag = `dm${++tags}`;
        game.spawned.set(tag, { event: event ? lua(event) : "", template, zone, x: Number(p[1]), y: Number(p[2]) });
        out.push(tag);
      }
      return { ok: true, action: "spawn", spawned: out };
    }
    if (/:_list\(/.test(code) || /:_sweep\(/.test(code)) {
      const e = event ? lua(event) : "";
      const mine = [...game.spawned.entries()].filter(([, s]) => s.event === e);
      if (/:_sweep\(/.test(code)) {
        for (const [tag] of mine) game.spawned.delete(tag);
        return { ok: true, action: "sweep", removed: mine.map(([t]) => t), count: mine.length };
      }
      return { ok: true, action: "list", count: mine.length, objects: mine.map(([tag, s]) => ({ tag, template: s.template, zone: s.zone, event: s.event })) };
    }
    // Any other snippet: a lookup that returns 1.
    return 1;
  }

  function onExec(cmd: string[], input: Buffer | undefined): ExecReply | undefined {
    const [bin, ...rest] = cmd;
    const text = (input ?? Buffer.alloc(0)).toString("utf8");
    // the eval hand-over: the snippet, then the console line, then the result file
    if (bin === "sh" && rest[1]?.includes('cat > "$2"') && rest[3] === evalDir) {
      files.set(rest[4]!, text);
      return { code: 0 };
    }
    if (bin === consoleCommand) {
      const line = rest[0] ?? "";
      game.console.push(line);
      const id = /^runLuaFunction GameMaster:eval:([A-Za-z0-9_-]+)/.exec(line)?.[1];
      if (id) {
        const code = files.get(`${evalDir}/${id}.lua`) ?? "";
        game.snippets.push(code);
        const value = answer(code);
        // as the module's eval writes it: a snippet that ran is ok, and a refusal it returns is one of its results
        // (game_master.lua, GameMaster:eval, write_eval_result); only a snippet that raised is ok = false
        files.set(`${evalDir}/${id}.json`, JSON.stringify({ ok: true, mode: /mode=read/.test(line) ? "read" : "change", results: value === undefined ? [] : [value], output: [] }));
      }
      return { code: 0 };
    }
    if (bin === "cat" && rest[0] && files.has(rest[0])) return { code: 0, stdout: files.get(rest[0]) };
    if (bin === "rm") {
      for (const f of rest.slice(1)) files.delete(f);
      return { code: 0 };
    }
    // the journal
    if (bin === "sh" && rest[1]?.includes('cat >> "$1"')) {
      game.journal.push(...text.split("\n").filter(Boolean));
      return { code: 0 };
    }
    // an override: written to a scratch file, checked, then moved
    if (bin === "sh" && rest[1]?.includes('cat > "$1"')) {
      files.set(rest[3]!, text);
      return { code: 0 };
    }
    if (bin === "luac5.3" || bin === "lua5.3") return { code: 0 };
    if (bin === "sh" && rest[1]?.includes('mv "$1" "$2"')) {
      game.overrides.set(rest[4]!, files.get(rest[3]!) ?? "");
      return { code: 0 };
    }
    if (bin === "test" && rest[0] === "-f") {
      const rel = /\/scripts\/(.+)$/.exec(rest[1] ?? "")?.[1];
      return { code: rel && game.scripts.has(rel) ? 0 : 1 };
    }
    if (bin === "grep" && rest[0] === "-rqE") {
      const name = /"([a-z0-9_]+)"/.exec(rest[1] ?? "")?.[1];
      return { code: name && game.mobiles.has(name) ? 0 : 1 };
    }
    return undefined;
  }

  return game;
}
