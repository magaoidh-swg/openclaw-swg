// The bridge verbs, journal, backup and restart against a fake Docker engine
// that answers the console line the way script.gm.gm_bridge will
// (docs/design/gm-bridge-protocol.md) and keeps gm-bridge-events.jsonl.
import { CUSTOM_BASE } from "../../packages/core/ruleset.fixture.ts";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply, type FakeContainer } from "../../packages/docker-engine/fake-docker.ts";
import { asPerson } from "../../packages/core/approvals.ts";
import { helloTen } from "./hello.fixture.ts";
import { createServer, type NgeSettings } from "./server.ts";
import { BODY_FIRST_LINE, evalSource, JAVAC_SH, PRUNE_SH, WRITE_SH } from "./eval.ts";
import { loadJournal } from "./gm.ts";
import { createTailer } from "./tail.ts";
import { resolveSettings } from "./tools.ts";

const STARTED = "2026-12-14T06:55:33.000000000Z";
const NOW = Date.parse("2026-12-14T21:00:00Z");
const EVENTS = "/swg-main/exe/linux/logs/gm-bridge-events.jsonl";

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

interface BridgeCall {
  method: string;
  params: Record<string, string>;
}

/** What the fake script does with one call: the reply line, and an optional result event. */
type Script = (call: BridgeCall) => { reply?: string; result?: Record<string, unknown> | null };

/** A file the fake container serves to the tail script, cat-style. */
class FakeFile {
  data: Buffer | undefined = Buffer.alloc(0);
  inode = "100";
  append(line: string) {
    this.data = Buffer.concat([this.data ?? Buffer.alloc(0), Buffer.from(`${line}\n`, "utf8")]);
  }
  tail(offset: number, max: number): ExecReply {
    if (!this.data) return { code: 0, stdout: "MISSING\n" };
    const s = this.data.length;
    const body = offset < s ? this.data.subarray(offset, offset + Math.min(max, s - offset)) : Buffer.alloc(0);
    return { code: 0, stdout: Buffer.concat([Buffer.from(`SIZE ${s} ${this.inode}\n`), body]) };
  }
}

function boot(
  opts: {
    script?: Script;
    settings?: Partial<NgeSettings>;
    chatLog?: string;
    dirExists?: boolean;
    expdpCode?: number;
    /** What javac answers for the eval file (default: compiles). */
    javac?: (file: string, source: string) => ExecReply;
  } = {},
) {
  return (async () => {
    const engine = await startFakeDocker();
    closers.push(() => engine.close());
    const calls: BridgeCall[] = [];
    const events = new FakeFile();
    const expdp: string[][] = [];
    /** Files written into the container (path → content), javac and prune calls. */
    const files = new Map<string, string>();
    const javac: string[][] = [];
    const prunes: string[][] = [];
    let now = NOW;
    let readyLogged = false;
    const script: Script =
      opts.script ??
      ((c) => ({
        reply: `OK ${c.params.id} accepted`,
        result: { ok: true, player: c.params.player, detail: `${c.method} done`, objects: c.method === "grant" || c.method === "spawn" ? ["9001", "9002"] : undefined },
      }));
    const cluster: FakeContainer = {
      status: "running",
      startedAt: STARTED,
      restarts: 0,
      image: "swgnge-swg:test",
      get logs() {
        const lines = [{ ts: "2026-12-14T06:56:04.000000000Z", text: "Cluster swg is ready for players." }];
        if (readyLogged) lines.push({ ts: new Date(now).toISOString(), text: "Cluster swg is ready for players." });
        return logFrames(lines);
      },
      onLifecycle(action) {
        if (action !== "stop") readyLogged = true;
      },
      onExec(cmd, input): ExecReply | undefined {
        if (cmd[0] === "sh" && cmd[2] === WRITE_SH) {
          files.set(cmd[4] ?? "", input?.toString("utf8") ?? "");
          return { code: 0 };
        }
        if (cmd[0] === "sh" && cmd[2] === JAVAC_SH) {
          javac.push(cmd);
          return opts.javac?.(cmd[6] ?? "", files.get(cmd[6] ?? "") ?? "") ?? { code: 0 };
        }
        if (cmd[0] === "sh" && cmd[2] === PRUNE_SH) {
          prunes.push(cmd);
          return { code: 0 };
        }
        if (cmd[0] === "sh" && cmd[2]?.includes("ServerConsole")) {
          const line = cmd[5] ?? "";
          const m = /^game any runScript gm\.gm_bridge (\w+) (.*)$/.exec(line);
          if (!m) return { code: 0, stdout: "" };
          const params = Object.fromEntries(new URLSearchParams((m[2] ?? "").replace(/\+/g, "%2B")));
          const call = { method: m[1] ?? "", params };
          // the bridge this service speaks; not one of the calls a test counts
          if (call.method === "hello") return { code: 0, stdout: `${helloTen(params.id)}\n` };
          // the ping that asks whether the game is up before its hello: answered by the script, not counted either
          if (call.method !== "ping") calls.push(call);
          const out = script(call);
          if (out.result) {
            const objects = out.result.objects;
            events.append(
              JSON.stringify({ ts: new Date(now).toISOString(), type: "result", id: params.id, ...out.result, ...(objects ? {} : { objects: undefined }) }),
            );
          }
          return { code: 0, stdout: `${out.reply ?? ""}\n` };
        }
        if (cmd[0] === "sh" && cmd[2]?.includes("SIZE")) return events.tail(Number(cmd[5]), Number(cmd[6]));
        if (cmd[0] === "grep" && cmd.at(-1) === EVENTS) {
          const needle = cmd[3] ?? "";
          const hits = (events.data?.toString("utf8") ?? "").split("\n").filter((l) => l && l.includes(needle));
          return hits.length ? { code: 0, stdout: `${hits.join("\n")}\n` } : { code: 1 };
        }
        if (cmd[0] === "tail" && cmd.at(-1) === EVENTS) {
          return events.data ? { code: 0, stdout: events.data.toString("utf8") } : { code: 1, stderr: `tail: cannot open '${EVENTS}': No such file or directory` };
        }
        if (cmd[0] === "awk" && cmd.at(-1)?.endsWith("master_item.tab") && cmd.some((arg) => arg.includes("{ print; exit }"))) {
          return { code: 0, stdout: "weapon_rifle_dlt20_x\tobject/weapon/ranged/rifle/rifle_dlt20.iff\t\t0\t0\t\n" };
        }
        if (cmd[0] === "cat" && cmd.at(-1)?.endsWith("/rifle_dlt20.tpf")) return { code: 0, stdout: "@class object_template 0\nmoveFlags = [MF_player]\n" };
        // a name looked up before a tool sends anything (names.ts): this game's tables have every name
        if (cmd[0] === "awk" || cmd[0] === "test") return { code: 0 };
        if (cmd[0] === "grep" && cmd.at(-1)?.endsWith(".tab")) {
          if (!cmd.at(-1)?.endsWith("master_item.tab")) return { code: 1 };
          if (!"weapon_rifle_dlt20_x dlt-20".includes((cmd[5] ?? "").toLowerCase())) return { code: 1 };
          return { code: 0, stdout: "1:name\tstring_name\n2:s\ts\n812:weapon_rifle_dlt20_x\tDLT-20\tweapon\n" };
        }
        if (cmd[0] === "grep" && cmd.at(-1)?.endsWith("swgchat.log")) return { code: 0, stdout: opts.chatLog ?? "2026-12-14 06:55:34,824 INFO Registrar listening @127.0.0.1:5000\n" };
        if (cmd[0] === "sqlite3") return { code: 0, stdout: "1|SYSTEM\n4|kira\n" };
        return undefined;
      },
    };
    engine.set("nge", cluster);
    engine.set("nge-db", {
      status: "running",
      startedAt: STARTED,
      restarts: 0,
      image: "oracle-free:test",
      onExec(cmd, input) {
        if (cmd[0] === "sqlplus") {
          const text = input?.toString("utf8") ?? "";
          if (text.includes("all_directories")) {
            return { code: 0, stdout: opts.dirExists === false ? "\nno rows selected\n" : "\n'DIR='||DIRECTORY_PATH\n----\nDIR=/opt/oracle/backups\n\n1 row selected.\n" };
          }
          return { code: 0, stdout: "" };
        }
        if (cmd[0]?.endsWith("expdp")) {
          expdp.push(cmd);
          const code = opts.expdpCode ?? 0;
          return { code, stderr: code === 0 ? 'Job "SWG"."SYS_EXPORT_SCHEMA_01" successfully completed at Mon Dec 14 21:00:30 2026' : "ORA-39002: invalid operation" };
        }
        return undefined;
      },
    });
    const settings: NgeSettings = {
      ...resolveSettings({
        serverContainer: "nge",
        databaseContainer: "nge-db",
        dbConnect: "u/p@localhost/FREEPDB1",
        protectedCharacters: ["Tobin"],
        staffCharacters: ["Kira"],
        // the server as it behaved before rulesets, as a running server is upgraded (#322); a test of a ruleset says its own
        ruleset: "custom",
        rules: CUSTOM_BASE,
      }),
      socketPath: engine.socketPath,
      requestTimeoutMs: 5_000,
      resultWaitMs: 2_000,
      ...opts.settings,
    };
    const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5_000 });
    const clock = {
      now: () => now,
      sleep: async (ms: number) => {
        now += ms;
      },
    };
    const server = createServer(settings, docker, clock);
    return { engine, server, calls, events, expdp, files, javac, prunes, docker, advance: (ms: number) => (now += ms) };
  })();
}

describe("bridge calls", () => {
  it("encodes the query, waits for the result, journals object ids", async () => {
    const { server, calls, engine } = await boot();
    const text = await server.gm.grant({ player: "Kira", kind: "static_item", name: "weapon_rifle_dlt20_x", count: 2 });
    // the grant, then the inventory read for what it made (#557)
    expect(calls.map((c) => c.method)).toEqual(["grant", "inventory"]);
    expect(calls[0]).toMatchObject({ method: "grant", params: { player: "kira", kind: "static_item", name: "weapon_rifle_dlt20_x", count: "2" } });
    const id = calls[0]?.params.id ?? "";
    expect(text).toContain(`grant ${id} accepted: static_item weapon_rifle_dlt20_x x2 to kira`);
    expect(text).toContain("objects=9001,9002");
    expect(text).toContain(`undo id=${id}`);
    // The console line travels as one argument, never through the shell.
    const exec = engine.execs.find((e) => e.cmd[2]?.includes("ServerConsole") && e.cmd[5]?.includes(" grant "));
    expect(exec?.cmd[5]).toMatch(/^game any runScript gm\.gm_bridge grant id=/);
    expect(exec?.cmd[2]).not.toContain("runScript");
    expect(await server.gm.history(10)).toMatch(new RegExp(`${id} grant ok player=kira .* objects=9001,9002 \\(undoable\\)`));
  });

  it("text with spaces and symbols survives the query", async () => {
    const { server, calls } = await boot();
    await server.gm.tell("kira", "Hello there & welcome = 100%");
    expect(calls[0]).toMatchObject({ method: "tell", params: { from: "Holocron", to: "kira", text: "Hello there & welcome = 100%" } });
  });

  it("refuses a reply with another request's id", async () => {
    const { server } = await boot({ script: () => ({ reply: "OK zz999 accepted" }) });
    await expect(server.gm.player({ player: "kira", action: "heal" })).rejects.toThrow(/answered request zz999/);
    expect(await server.gm.history(10)).toMatch(/journal is empty/);
  });

  it("an ERROR reply refuses and journals nothing", async () => {
    const { server } = await boot({ script: (c) => ({ reply: `ERROR ${c.params.id} no such player` }) });
    await expect(server.gm.grant({ player: "nobody", kind: "frog" })).rejects.toThrow(/the bridge refused grant: no such player/);
    expect(await server.gm.history(10)).toMatch(/journal is empty/);
  });

  it("no reply line: says the bridge is not deployed", async () => {
    const { server } = await boot({ script: () => ({}) });
    await expect(server.bridge("ping", {})).rejects.toThrow(/no bridge reply .* Is the GM bridge \(dsrc script gm\/gm_bridge.java\) deployed/);
  });

  it("reports a player verb's result without a timeout line, and reports silence as a timeout", async () => {
    let answered = true;
    const { server } = await boot({
      script: (c) => ({ reply: `OK ${c.params.id} accepted`, result: answered ? { ok: true, detail: "healed" } : null }),
    });
    const heal = () => server.gm.player({ player: "kira", action: "heal" });
    const result = await heal();
    expect(result).toContain("healed");
    expect(result).not.toContain("no result within");
    answered = false;
    expect(await heal()).toContain("no result within 2 s");
  });

  it("a late result: the wait gives up, undo finds the objects in the events file later", async () => {
    let withhold = true;
    const { server, calls, events } = await boot({
      script: (c) => ({ reply: `OK ${c.params.id} accepted`, result: withhold ? null : { ok: true, detail: "destroyed" } }),
    });
    const text = await server.gm.spawn({ player: "kira", mobile: "krayt_dragon", count: 3 });
    expect(text).toMatch(/no result within 2 s/);
    // the spawn's own id: what its creatures may pay is read from the game before it is sent (#566)
    const id = calls.find((c) => c.method === "spawn")?.params.id ?? "";
    expect(await server.gm.undo(undefined)).toMatch(/cannot undo .* yet/);
    events.append(JSON.stringify({ ts: "2026-12-14T21:00:05Z", type: "result", id, ok: true, objects: ["77", "78", "79"] }));
    withhold = false;
    const undo = await server.gm.undo(id);
    expect(calls.at(-1)).toMatchObject({ method: "destroy", params: { oids: "77,78,79" } });
    expect(undo).toContain("destroy 77,78,79");
    expect(await server.gm.undo(undefined)).toMatch(/nothing to undo/);
  });
});

describe("treasure maps", () => {
  it("a treasure map's bare template is refused: it is given as the static item (#400)", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.grant({ player: "kira", kind: "template", name: "object/tangible/treasure_map/treasure_map_base.iff" })).rejects.toThrow(/kind=static_item name=item_treasure_map_<tier>/);
    expect(calls).toHaveLength(0);
  });
});

describe("inspect and quests", () => {
  it("inspect returns the result's text and journals nothing", async () => {
    const { server, calls } = await boot({ script: (c) => ({ reply: `OK ${c.params.id} accepted`, result: { ok: true, player: "kira", detail: "level=12 profession=smuggler_1a faction=Rebel" } }) });
    expect(await server.gm.inspect({ player: "Kira" })).toBe("level=12 profession=smuggler_1a faction=Rebel");
    expect(calls[0]).toMatchObject({ method: "inspect", params: { player: "kira" } });
    expect(server.gm.journalEntries()).toHaveLength(0);
  });

  it("quest list and status only read, protected characters included", async () => {
    const { server, calls } = await boot({ script: (c) => ({ reply: `OK ${c.params.id} accepted`, result: { ok: true, detail: `${c.params.action} ok` } }) });
    expect(await server.gm.quest({ player: "tobin", action: "list", match: "Legacy" })).toBe("list ok");
    expect(calls[0]?.params).toMatchObject({ player: "tobin", action: "list", state: "active", match: "legacy" });
    await server.gm.quest({ player: "tobin", action: "status", name: "quest/legacy_head_start" });
    expect(calls[1]?.params).toMatchObject({ action: "status", name: "legacy_head_start" });
    expect(server.gm.journalEntries()).toHaveLength(0);
  });

  it("grant, complete and clear are journalled, not undoable, and guarded", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.quest({ player: "tobin", action: "complete", name: "legacy_head_start" })).rejects.toThrow(/protected character/);
    expect(calls).toHaveLength(0);
    // this game's quest tables cannot be read: what the quest pays is not known, and an agent's call waits for a person (#543)
    await expect(server.gm.quest({ player: "kira", action: "complete", name: "legacy_head_start" })).rejects.toThrow(/pays what this server cannot read: the game's tables of quest\/legacy_head_start cannot be read/);
    expect(calls).toHaveLength(0);
    const text = await asPerson("operator", () => server.gm.quest({ player: "kira", action: "complete", name: "legacy_head_start" }));
    expect(calls[0]).toMatchObject({ method: "quest", params: { player: "kira", action: "complete", name: "legacy_head_start" } });
    expect(text).toContain("journalled (not undoable)");
    expect(server.gm.journalEntries()[0]).toMatchObject({ tool: "quest", player: "kira", undoable: false, ok: true });
  });

  it("signal updates a waiting step: checked, guarded, sent as signal, journalled and not undoable (#391)", async () => {
    const refusal = "not sent: signal cb_pointer_sinis would also wake another_quest task 1 (the game wakes every step that waits for it)";
    let result = { ok: true, detail: "sent signal cb_pointer_sinis to quest corellia_cb_1_pointer task 0 (before: cb_pointer_sinis(0/2)); one signal counted: read status" };
    const { server, calls } = await boot({
      script: (c) => ({ reply: `OK ${c.params.id} accepted`, result }),
    });
    const quests = () => calls.filter((c) => c.method === "quest");
    await expect(server.gm.quest({ player: "kira", action: "signal", name: "corellia_cb_1_pointer" })).rejects.toThrow(/needs signal_name/);
    await expect(server.gm.quest({ player: "kira", action: "signal", name: "corellia_cb_1_pointer", signal_name: "a.b" })).rejects.toThrow(/needs signal_name/);
    await expect(server.gm.quest({ player: "kira", action: "signal", name: "corellia_cb_1_pointer", signal_name: "a b;c" })).rejects.toThrow(/needs signal_name/);
    await expect(server.gm.quest({ player: "kira", action: "signal", signal_name: "cb_pointer_sinis" })).rejects.toThrow(/needs name/);
    await expect(server.gm.quest({ player: "tobin", action: "signal", name: "corellia_cb_1_pointer", signal_name: "cb_pointer_sinis" })).rejects.toThrow(/protected character/);
    // this made-up game has no tables for the quest: what its signal may pay cannot be read, so a person decides (#543)
    await expect(server.gm.quest({ player: "kira", action: "signal", name: "corellia_cb_1_pointer", signal_name: "cb_pointer_sinis" })).rejects.toThrow(/pays what this server cannot read: the game's tables of quest\/corellia_cb_1_pointer cannot be read/);
    expect(quests()).toHaveLength(0);
    const text = await asPerson("operator", () => server.gm.quest({ player: "kira", action: "signal", name: "quest/corellia_cb_1_pointer", signal_name: " cb_pointer_sinis " }));
    expect(quests()[0]).toMatchObject({ method: "quest", params: { player: "kira", action: "signal", name: "corellia_cb_1_pointer", signal: "cb_pointer_sinis" } });
    expect(text).toContain(result.detail);
    expect(text).toContain("journalled (not undoable)");
    expect(server.gm.journalEntries()[0]).toMatchObject({ tool: "quest", player: "kira", undoable: false, ok: true });
    result = { ok: false, detail: refusal };
    expect(await asPerson("operator", () => server.gm.quest({ player: "kira", action: "signal", name: "corellia_cb_1_pointer", signal_name: "cb_pointer_sinis" }))).toContain(refusal);
    expect(server.gm.journalEntries().at(-1)).toMatchObject({ tool: "quest", player: "kira", undoable: false, ok: false });
  });

  it("a failed read is a refusal with the game's reason; bad arguments never reach the bridge", async () => {
    const { server, calls } = await boot({ script: (c) => ({ reply: `OK ${c.params.id} accepted`, result: { ok: false, detail: "unknown quest 'nope'" } }) });
    await expect(server.gm.quest({ player: "kira", action: "status", name: "nope" })).rejects.toThrow(/unknown quest 'nope'/);
    const sent = calls.length;
    await expect(server.gm.quest({ player: "kira", action: "skip" })).rejects.toThrow(/action must be one of/);
    await expect(server.gm.quest({ player: "kira", action: "complete" })).rejects.toThrow(/needs name/);
    await expect(server.gm.quest({ player: "kira", action: "complete", name: "../x.iff" })).rejects.toThrow(/needs name/);
    await expect(server.gm.quest({ player: "kira", action: "list", state: "all" })).rejects.toThrow(/active or completed/);
    await expect(server.gm.quest({ player: "kira", action: "list", match: "a b" })).rejects.toThrow(/match/);
    expect(calls).toHaveLength(sent);
  });
});

describe("faction, badges, collections, object variables, lots, broadcast", () => {
  it("reads are not journalled and work on protected characters", async () => {
    const { server, calls } = await boot({ script: (c) => ({ reply: `OK ${c.params.id} accepted`, result: { ok: true, detail: `${c.method} read` } }) });
    expect(await server.gm.faction({ player: "tobin", action: "get" })).toBe("faction read");
    expect(await server.gm.badge({ player: "tobin", action: "has", name: "exp_tat_bens_hut" })).toBe("badge read");
    expect(await server.gm.collection({ player: "tobin", action: "status", name: "col_enzyme_colors" })).toBe("collection read");
    expect(await server.gm.objvar({ player: "tobin", action: "list" })).toBe("objvar read");
    expect(await server.gm.inventory({ player: "tobin" })).toBe("inventory read");
    expect(await server.gm.lots({ player: "tobin" })).toBe("lots read");
    expect(calls.map((c) => c.method)).toEqual(["faction", "badge", "collection", "objvar", "inventory", "lots"]);
    expect(server.gm.journalEntries()).toHaveLength(0);
  });

  it("changes are journalled, guarded and sent with exactly the validated arguments", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.faction({ player: "tobin", action: "set", faction: "Rebel" })).rejects.toThrow(/protected character/);
    await server.gm.faction({ player: "kira", action: "set", faction: "Rebel", status: "declared" });
    await server.gm.faction({ player: "kira", action: "standing", faction: "Imperial", value: -200 });
    await server.gm.badge({ player: "kira", action: "grant", name: "exp_tat_bens_hut" });
    // a collection's own reward is paid by its script and no table says it (#543): only a person's call goes on
    await expect(server.gm.collection({ player: "kira", action: "add", name: "col_red_enzyme" })).rejects.toThrow(/pays what this server cannot read: a slot that completes its collection pays the collection's own reward/);
    await asPerson("operator", () => server.gm.collection({ player: "kira", action: "add", name: "col_red_enzyme" }));
    await server.gm.objvar({ player: "kira", action: "set", name: "event.intro_seen", type: "int", value: 1 });
    await server.gm.lots({ player: "kira", delta: -2 });
    expect(calls.map((c) => c.params)).toMatchObject([
      { player: "kira", action: "set", faction: "Rebel", status: "declared" },
      { player: "kira", action: "standing", faction: "Imperial", value: "-200" },
      { player: "kira", action: "grant", name: "exp_tat_bens_hut" },
      { player: "kira", action: "add", name: "col_red_enzyme", count: "1" },
      { player: "kira", action: "set", name: "event.intro_seen", type: "int", value: "1" },
      { player: "kira", delta: "-2" },
    ]);
    expect(server.gm.journalEntries().map((e) => [e.tool, e.undoable])).toEqual([
      ["faction", false], ["faction", false], ["badge", false], ["collection", false], ["objvar", false], ["lots", false],
    ]);
  });

  it("bad arguments never reach the bridge", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.faction({ player: "kira", action: "set", faction: "Hutt" })).rejects.toThrow(/faction must be one of Rebel, Imperial, neutral/);
    await expect(server.gm.faction({ player: "kira", action: "standing", faction: "neutral", value: 1 })).rejects.toThrow(/faction must be one of Rebel, Imperial$/);
    await expect(server.gm.faction({ player: "kira", action: "standing", faction: "Rebel", value: 9000 })).rejects.toThrow(/-5000 to 5000/);
    await expect(server.gm.badge({ player: "kira", action: "grant", name: "../x" })).rejects.toThrow(/slot name/);
    await expect(server.gm.collection({ player: "kira", action: "add", name: "col_x", count: 5000 })).rejects.toThrow(/1 to 1000/);
    await expect(server.gm.objvar({ player: "kira", action: "set", name: "a b", type: "int", value: "1" })).rejects.toThrow(/object variable name/);
    await expect(server.gm.objvar({ player: "kira", action: "set", name: "a.b", type: "int", value: "one" })).rejects.toThrow(/whole number/);
    await expect(server.gm.objvar({ player: "kira", action: "set", name: "a.b", type: "bool", value: "1" })).rejects.toThrow(/type must be one of/);
    await expect(server.gm.lots({ player: "kira", delta: 500 })).rejects.toThrow(/-50 to 50/);
    expect(calls).toHaveLength(0);
  });

  it("a wide broadcast needs a person; an area broadcast needs a player", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.broadcast({ scope: "galaxy", text: "hello" })).rejects.toThrow(/needs a person's approval: a galaxy broadcast reaches every player/);
    await expect(server.gm.broadcast({ scope: "planet", player: "kira", text: "hello" })).rejects.toThrow(/needs a person's approval/);
    await expect(server.gm.broadcast({ scope: "area", text: "hello" })).rejects.toThrow(/first name/);
    await expect(server.gm.broadcast({ scope: "area", player: "kira", text: "two\nlines" })).rejects.toThrow(/one line/);
    expect(calls).toHaveLength(0);
    await server.gm.broadcast({ scope: "area", player: "kira", text: "The event starts now." });
    await asPerson("operator", () => server.gm.broadcast({ scope: "galaxy", text: "Restart in 10 minutes." }));
    expect(calls.map((c) => c.params)).toMatchObject([
      { player: "kira", scope: "area", range: "64", text: "The event starts now." },
      { scope: "galaxy", text: "Restart in 10 minutes." },
    ]);
    expect(calls[1]?.params.player).toBeUndefined();
  });

  it("new player actions pass through", async () => {
    const { server, calls } = await boot();
    for (const action of ["kill", "freeze", "unfreeze", "invulnerable", "vulnerable"]) await server.gm.player({ player: "kira", action });
    expect(calls.map((c) => c.params.action)).toEqual(["kill", "freeze", "unfreeze", "invulnerable", "vulnerable"]);
  });
});

describe("journal on disk", () => {
  it("survives a restart, with results and undo state", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "swg-gamemaster-journal-")), "state", "journal.jsonl");
    const first = await boot({ settings: { journalFile: file } });
    await first.server.gm.grant({ player: "kira", kind: "frog" });
    const id = first.calls[0]?.params.id ?? "";
    expect(loadJournal(file)).toMatchObject([{ id, tool: "grant", ok: true, objects: ["9001", "9002"], undoable: true }]);
    const second = await boot({ settings: { journalFile: file } });
    expect(second.server.gm.journalEntries()).toHaveLength(1);
    expect(await second.server.gm.undo(id)).toContain("destroy 9001,9002");
    expect(loadJournal(file).map((e) => e.tool)).toEqual(["grant", "undo"]);
    expect(await second.server.gm.history(undefined)).toContain(id);
  });

  it("a missing or torn file is an empty or shorter journal, never an error", () => {
    expect(loadJournal(undefined)).toEqual([]);
    expect(loadJournal("/nonexistent/journal.jsonl")).toEqual([]);
    const file = join(mkdtempSync(join(tmpdir(), "swg-gamemaster-journal-")), "j.jsonl");
    writeFileSync(file, JSON.stringify({ t: "2026-12-15T00:00:00Z", id: "a1", tool: "grant", detail: "x", undoable: false }) + '\n{"t":"torn');
    expect(loadJournal(file).map((e) => e.id)).toEqual(["a1"]);
  });
});

describe("guards", () => {
  it("a change to a protected character needs a person", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.grant({ player: "tobin", kind: "frog" })).rejects.toThrow(/protected character/);
    await expect(server.gm.player({ player: "Tobin", action: "warp", scene: "naboo", x: 1, z: 2 })).rejects.toThrow(/protected/);
    await expect(server.gm.spawn({ player: "tobin", mobile: "rancor" })).rejects.toThrow(/protected/);
    expect(calls).toHaveLength(0);
    await asPerson("operator", () => server.gm.grant({ player: "tobin", kind: "frog" }));
    expect(calls).toHaveLength(1);
  });

  it("bulk grants and big credit grants need a person; hard caps hold", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.grant({ player: "kira", kind: "static_item", name: "weapon_rifle_dlt20_x", count: 11 })).rejects.toThrow(/bulk grant/);
    await expect(server.gm.grant({ player: "kira", kind: "credits", count: 2_000_000 })).rejects.toThrow(/above the cap/);
    await expect(asPerson("operator", () => server.gm.grant({ player: "kira", kind: "template", name: "object/x.iff", count: 101 }))).rejects.toThrow(/1 to 100/);
    await expect(server.gm.spawn({ player: "kira", mobile: "rancor", count: 21 })).rejects.toThrow(/1 to 20/);
    await expect(server.gm.grant({ player: "kira", kind: "wand" })).rejects.toThrow(/kind must be one of/);
    await expect(server.gm.grant({ player: "kira", kind: "skill", name: "a b" })).rejects.toThrow(/needs name/);
    await expect(server.gm.player({ player: "kira", action: "warp", scene: "naboo" })).rejects.toThrow(/warp needs x/);
    await expect(server.gm.grant({ player: "kira; rm", kind: "frog" })).rejects.toThrow(/first name/);
    expect(calls).toHaveLength(0);
    await asPerson("operator", () => server.gm.grant({ player: "kira", kind: "credits", count: 2_000_000 }));
    // a person's own grant goes on: the character's level is read for the reward table, then it is sent
    expect(calls.map((c) => c.method)).toEqual(["inspect", "grant"]);
    expect(calls[1]?.params).toMatchObject({ kind: "credits", count: "2000000" });
  });

  it("credits, skills and xp are not undoable, and undo says so", async () => {
    const { server, calls } = await boot();
    const text = await server.gm.grant({ player: "kira", kind: "skill", name: "class_medic_phase1_novice" });
    expect(text).toContain("journalled (not undoable)");
    const id = calls[0]?.params.id ?? "";
    expect(await server.gm.undo(id)).toMatch(/not undoable: credits, skills, xp/);
    expect(await server.gm.undo(undefined)).toMatch(/nothing to undo/);
  });

  it("qatool runs only as a listed staff character", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.qatool({ player: "tobin", command: "heal" })).rejects.toThrow(/not in config staffCharacters/);
    await server.gm.qatool({ player: "Kira", command: "/qatool frog" });
    expect(calls[0]).toMatchObject({ method: "qatool", params: { player: "kira", command: "frog" } });
    const off = await boot({ settings: { staffCharacters: [] } });
    await expect(off.server.gm.qatool({ player: "kira", command: "heal" })).rejects.toThrow(/qatool is off/);
  });

  it("long tells are split at 512 characters", async () => {
    const { server, calls } = await boot();
    expect(await server.gm.tell("kira", "y".repeat(1100))).toBe("sent 3 tell(s) to kira from Holocron");
    expect(calls.map((c) => c.params.text?.length)).toEqual([512, 512, 76]);
  });
});

describe("events and catalog", () => {
  it("events filters by type and since", async () => {
    const { server, events } = await boot();
    events.append('{"ts":"2026-12-14T20:00:00Z","type":"login","player":"kira","oid":"1","scene":"tatooine"}');
    events.append("{torn");
    events.append('{"ts":"2026-12-14T20:55:00Z","type":"logout","player":"kira","oid":"1"}');
    expect(await server.events({ types: ["login"] })).toBe("2026-12-14T20:00:00Z login player=kira oid=1 scene=tatooine");
    expect(await server.events({ since: "10m" })).toBe("2026-12-14T20:55:00Z logout player=kira oid=1");
    await expect(server.events({ since: "yesterday" })).rejects.toThrow(/not a duration/);
  });

  it("each read of the event file is handed to its listeners once, after it is stored (issue #211: events start turns)", async () => {
    const { server, events } = await boot();
    const got: string[][] = [];
    server.onEvents((read) => void got.push(read.map((e) => `${e.type}:${e.kind ?? ""}`)));
    // the first read starts at the end of the file: nothing written before the service read it wakes anyone
    events.append('{"ts":"2026-12-14T20:00:00Z","type":"scene","scene":"sc-1","actor":"9","kind":"heard","who":"kira","text":"old"}');
    await server.waitForResult("a-none", 0);
    events.append('{"ts":"2026-12-14T20:01:00Z","type":"scene","scene":"sc-1","actor":"9","kind":"heard","who":"kira","text":"new"}');
    events.append('{"ts":"2026-12-14T20:01:01Z","type":"chronicle","player":"kira","oid":"7","kind":"complete"}');
    await server.waitForResult("a-none", 0);
    await server.waitForResult("a-none", 0);
    expect(got.filter((r) => r.length)).toEqual([["scene:heard", "chronicle:complete"]]);
  });

  it("events with no file yet", async () => {
    const { server, events } = await boot();
    events.data = undefined;
    expect(await server.events({})).toMatch(/no events yet/);
  });

  it("catalog returns names usable by grant", async () => {
    const { server } = await boot();
    const text = await server.catalog("dlt20", undefined, undefined);
    expect(text).toBe("[item] 1 match(es); use as grant kind=static_item name=<name>\n  weapon_rifle_dlt20_x  | DLT-20 | weapon");
    await expect(server.catalog("x", "ship", undefined)).rejects.toThrow(/kind must be one of/);
  });
});

describe("tailer", () => {
  it("follows appends, survives a missing file and a rotation, holds a torn line", async () => {
    const file = new FakeFile();
    const exec = async (cmd: string[]) => {
      const r = file.tail(Number(cmd[5]), Number(cmd[6]));
      return { code: r.code, stdout: r.stdout?.toString() ?? "", stderr: "" };
    };
    file.append("old");
    const t = createTailer("/f", exec);
    expect(await t.read()).toEqual([]); // primes at the end
    file.append("one");
    file.data = Buffer.concat([file.data as Buffer, Buffer.from("tw")]);
    expect(await t.read()).toEqual(["one"]);
    file.data = Buffer.concat([file.data as Buffer, Buffer.from("o\n")]);
    expect(await t.read()).toEqual(["two"]);
    file.data = undefined;
    expect(await t.read()).toEqual([]);
    file.data = Buffer.alloc(0);
    file.append("fresh");
    expect(await t.read()).toEqual(["fresh"]);
    file.inode = "200";
    file.data = Buffer.from("rotated-a\nrotated-b\nrotated-c\n");
    expect(await t.read()).toEqual(["rotated-a", "rotated-b", "rotated-c"]);
  });

  it("primed with a byte budget keeps whole trailing lines only", async () => {
    const file = new FakeFile();
    for (const l of ["aaaa", "bbbb", "cccc"]) file.append(l);
    const exec = async (cmd: string[]) => {
      const r = file.tail(Number(cmd[5]), Number(cmd[6]));
      return { code: r.code, stdout: r.stdout?.toString() ?? "", stderr: "" };
    };
    const t = createTailer("/f", exec);
    await t.prime(5);
    expect(await t.read()).toEqual(["cccc"]);
    const u = createTailer("/f", exec);
    await u.prime(7);
    expect(await u.read()).toEqual(["cccc"]);
  });
});

describe("backup", () => {
  it("refuses while the Oracle directory object is missing", async () => {
    const { server, expdp } = await boot({ dirExists: false });
    await expect(server.backup("x")).rejects.toThrow(/directory object SWG_BACKUPS does not exist/);
    expect(expdp).toHaveLength(0);
    expect(server.lastBackup()).toBeNull();
  });

  it("runs expdp with the configured path, schema and directory, and records it", async () => {
    const { server, expdp } = await boot();
    const text = await server.backup("pre-event");
    expect(expdp[0]).toEqual([
      "/opt/oracle/product/26ai/dbhomeFree/bin/expdp",
      "u/p@localhost/FREEPDB1",
      "schemas=SWG",
      "directory=SWG_BACKUPS",
      "dumpfile=swgnge-20261214-210000-pre-event.dmp",
      "logfile=swgnge-20261214-210000-pre-event.log",
      "flashback_time=systimestamp",
    ]);
    expect(text).toContain("backup /opt/oracle/backups/swgnge-20261214-210000-pre-event.dmp");
    expect(text).toContain("backup complete");
    expect(server.lastBackup()).toMatchObject({ ok: true, dir: "/opt/oracle/backups/swgnge-20261214-210000-pre-event.dmp" });
  });

  it("a failed export is recorded as failed", async () => {
    const { server } = await boot({ expdpCode: 1 });
    expect(await server.backup(undefined)).toMatch(/backup FAILED \(expdp exited 1\)/);
    expect(server.lastBackup()?.ok).toBe(false);
  });
});

describe("restart guards", () => {
  const ONLINE = [
    "2026-12-14 06:55:34,824 INFO Registrar listening @127.0.0.1:5000",
    "2026-12-14 18:11:21,297 INFO LOGINAVATAR request received kira@SOE+SWG+swg",
  ].join("\n");

  it("refuses while anyone is online", async () => {
    const { server, engine } = await boot({ chatLog: ONLINE });
    await expect(server.restart("restart")).rejects.toThrow(/1 player\(s\) online \(kira\)/);
    expect(engine.lifecycle).toEqual([]);
  });

  it("refuses without a fresh backup, and with a failed or stale one", async () => {
    const { server, engine, advance } = await boot();
    await expect(server.restart("stop")).rejects.toThrow(/no backup taken by backup/);
    await server.backup("x");
    advance(16 * 60_000);
    await expect(server.restart("stop")).rejects.toThrow(/is 16 min old/);
    expect(engine.lifecycle).toEqual([]);
  });

  it("restarts with a 300 s grace and waits for the ready line", async () => {
    const { server, engine } = await boot();
    await server.backup("x");
    expect(await server.restart("restart")).toBe("nge: Cluster swg is ready for players");
    expect(engine.lifecycle).toEqual(["restart nge t=300"]);
  });

  it("stop uses t=300; start needs no guard", async () => {
    const { server, engine } = await boot();
    await server.backup("x");
    expect(await server.restart("stop")).toMatch(/nge stopped/);
    expect(await server.restart("start")).toBe("nge: Cluster swg is ready for players");
    expect(engine.lifecycle).toEqual(["stop nge t=300", "start nge"]);
    await expect(server.restart("reboot")).rejects.toThrow(/usage/);
  });
});

// ---------------------------------------------------------------- eval

const SRC = "/swg-main/dsrc/sku.0/sys.server/compiled/game";
const DATA = "/swg-main/data/sku.0/sys.server/compiled/game";

/** The bridge's eval method as the dsrc side answers it: sync without a player, a result event with one. */
function evalScript(run: (c: BridgeCall) => { ok: boolean; text: string }): Script {
  return (c) => {
    if (c.method !== "eval") return { reply: `OK ${c.params.id} accepted`, result: { ok: true, player: c.params.player, detail: `${c.method} done` } };
    const r = run(c);
    if (!c.params.player) {
      const line = r.text.replace(/\\/g, "\\\\").replace(/\n/g, "\\n");
      return { reply: `${r.ok ? "OK" : "ERROR"} ${c.params.id} ${line}`, result: { ok: r.ok, detail: r.text } };
    }
    return { reply: `OK ${c.params.id} accepted`, result: { ok: r.ok, player: c.params.player, detail: r.text } };
  };
}

describe("eval", () => {
  it("wraps the body in a fresh class, compiles it, runs it in console context and unescapes the reply", async () => {
    const { server, calls, files, javac, prunes, engine } = await boot({ script: evalScript(() => ({ ok: true, text: "a\\b\nsecond" })) });
    const text = await server.gm.eval({ mode: "read", code: 'return "x";' });
    expect(calls).toHaveLength(1);
    const call = calls[0] as BridgeCall;
    const id = call.params.id ?? "";
    const cls = `e_${id}`;
    expect(call).toMatchObject({ method: "eval", params: { class: cls } });
    expect(call.params.player).toBeUndefined();
    const file = `${SRC}/script/gm/eval/${cls}.java`;
    expect(files.get(file)).toBe(evalSource(cls, 'return "x";', `eval ${id} mode=read console context`));
    expect(files.get(file)).toContain(`public class ${cls} extends script.base_script`);
    // the code went in on stdin, never in the shell string
    const write = engine.execs.find((e) => e.cmd[2] === WRITE_SH);
    expect(write?.cmd.join(" ")).not.toContain("return");
    expect(javac[0]?.slice(3)).toEqual(["sh", DATA, SRC, file]);
    expect(prunes[0]?.slice(4)).toEqual([`${SRC}/script/gm/eval`, `${DATA}/script/gm/eval`, "50"]);
    expect(text).toContain(`eval (read, console context) ${id} ok:\na\\b\nsecond`);
    expect(text).toContain("journalled (no undo)");
    expect(await server.gm.history(5)).toMatch(new RegExp(`${id} eval ok mode=read return "x"; \\(not undoable\\)`));
  });

  it("passes compiler errors back with body line numbers; nothing runs", async () => {
    const { server, calls } = await boot({
      javac: (file) => ({
        code: 1,
        stdout: `${file}:${BODY_FIRST_LINE + 1}: error: cannot find symbol\n        fooBar(self);\n        ^\n  symbol:   method fooBar(obj_id)\n1 error\n`,
      }),
    });
    const text = await server.gm.eval({ mode: "read", code: 'String s = "";\nfooBar(self);\nreturn s;' });
    expect(calls).toHaveLength(0);
    expect(text).toContain("did not compile; nothing ran");
    expect(text).toContain("body line 2: error: cannot find symbol");
    expect(text).toContain("symbol:   method fooBar(obj_id)");
    expect(text).not.toContain("/swg-main/");
    expect(await server.gm.history(5)).toMatch(/eval FAILED mode=read .*\(did not compile\)/);
  });

  it("with a player: runs on the player's server, waits for the result, maps stack frames", async () => {
    const { server, calls } = await boot({
      script: evalScript((c) => ({ ok: false, text: `exception: java.lang.NullPointerException\n  at script.gm.eval.${c.params.class}.run(${c.params.class}.java:${BODY_FIRST_LINE})` })),
    });
    const text = await server.gm.eval({ mode: "read", player: "Kira", code: "return getName(self);", args: { what: "name" } });
    expect(calls[0]?.params).toMatchObject({ player: "kira", what: "name" });
    expect(text).toContain("eval (read, on kira)");
    expect(text).toContain("FAILED:");
    expect(text).toContain("NullPointerException");
    expect(text).toContain("(body line 1)");
  });

  it("player offline: the bridge's ERROR means nothing ran, journalled as failed", async () => {
    const { server } = await boot({ script: (c) => ({ reply: `ERROR ${c.params.id} player offline` }) });
    const text = await server.gm.eval({ player: "kira", code: "return \"\";", undo: "return \"\";" });
    expect(text).toMatch(/refused eval \(nothing ran\): player offline/);
    expect(text).toContain("(failed, nothing to undo)");
    expect(await server.gm.undo(undefined)).toMatch(/nothing to undo/);
  });

  it("change journals the undo body; undo runs it with the same player and args", async () => {
    const { server, calls, files } = await boot({ script: evalScript((c) => ({ ok: true, text: `ran ${c.params.class}` })) });
    const text = await server.gm.eval({
      player: "kira",
      code: 'setObjVar(self, "x", args.getString("v"));\nreturn "set";',
      undo: 'removeObjVar(self, "x");\nreturn "removed";',
      args: { v: "7" },
      summary: "set x on kira",
    });
    const id = calls[0]?.params.id ?? "";
    expect(text).toContain(`journalled; undo with undo id=${id}`);
    expect(await server.gm.history(5)).toMatch(new RegExp(`${id} eval ok player=kira mode=change set x on kira \\(undoable\\)`));
    const undo = await server.gm.undo(undefined);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.params).toMatchObject({ player: "kira", v: "7" });
    const undoFile = [...files.entries()].find(([k]) => k.includes(calls[1]?.params.class ?? "?"));
    expect(undoFile?.[1]).toContain('removeObjVar(self, "x");');
    expect(undoFile?.[1]).toContain(`undoes ${id}`);
    expect(undo).toContain(`undo of ${id}, eval ${calls[1]?.params.id} ok:`);
    expect(await server.gm.history(5)).toContain(`undoes ${id}`);
    expect(await server.gm.undo(undefined)).toMatch(/nothing to undo/);
  });

  it("guards: modes, undo, protected characters, the read and danger checks, size, args", async () => {
    const { server, calls, files } = await boot();
    const refuse = (p: Record<string, unknown>, re: RegExp) => expect(server.gm.eval(p)).rejects.toThrow(re);
    await refuse({}, /code is required/);
    await refuse({ code: 'return "";' }, /mode=change needs `undo`/);
    await refuse({ code: 'return "";', mode: "read", undo: "return \"\";" }, /mode=read takes no undo/);
    await refuse({ code: 'return "";', mode: "dangerous" }, /needs a person's approval: a dangerous eval/);
    await refuse({ code: 'return "";', mode: "wild" }, /mode must be one of/);
    await refuse({ code: 'return "";', undo: 'return "";', player: "tobin" }, /protected character/);
    await refuse({ code: 'obj_id t = getPlayerIdFromFirstName("tobin"); return "";', undo: 'return "";' }, /names the protected character\(s\) Tobin/);
    await refuse({ code: 'setObjVar(self, "a", 1); return "";', mode: "read" }, /mode=read refuses setObjVar\(/);
    await refuse({ code: 'skill.grantSkill(self, "x"); return "";', mode: "read" }, /mode=read refuses grantSkill\(/);
    await refuse({ code: 'Runtime.getRuntime().exec("ls"); return "";', undo: 'return "";' }, /uses Runtime .* needs mode=dangerous/);
    await refuse({ code: 'destroyObject(getObjIdWithNull(5)); return "";', undo: 'return "";' }, /destroyObject\(: deleting objects needs mode=destructive/);
    await refuse({ code: "int x = 1;", mode: "read" }, /must return a String/);
    await refuse({ code: `return "${"y".repeat(20_001)}";`, mode: "read" }, /longer than 20000 bytes/);
    await refuse({ code: 'return "";', mode: "read", args: { id: "x" } }, /args key "id"/);
    expect(calls).toHaveLength(0);
    expect(files.size).toBe(0);
  });

  it("reads of protected characters are allowed; calls in strings and comments are not writes", async () => {
    const { server, calls } = await boot({ script: evalScript(() => ({ ok: true, text: "fine" })) });
    await server.gm.eval({ mode: "read", player: "tobin", code: '// setObjVar(self) would write\nreturn "setObjVar(self, x)";' });
    expect(calls[0]?.params.player).toBe("tobin");
    const changed = await asPerson("operator", () => server.gm.eval({ player: "tobin", code: 'return "";', undo: 'return "";' }));
    expect(changed).toContain("ok:");
  });

  it("dangerous takes a backup first, and refuses when the backup fails", async () => {
    const good = await boot({ script: evalScript(() => ({ ok: true, text: "ok" })) });
    const text = await asPerson("operator", () => good.server.gm.eval({ mode: "dangerous", code: 'Thread.sleep(1); return "";' }));
    expect(good.expdp).toHaveLength(1);
    expect(text).toMatch(/^backup first: backup \/opt\/oracle\/backups\/swgnge-.*-pre-eval-dangerous\.dmp/);
    const bad = await boot({ expdpCode: 1 });
    await expect(asPerson("operator", () => bad.server.gm.eval({ mode: "destructive", code: 'return "";' }))).rejects.toThrow(/backup before a destructive eval did not complete/);
    expect(bad.files.size).toBe(0);
  });
});

describe("0.3.0 extras", () => {
  it("player revoke_skills sends the prefixes; short prefixes are refused", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.player({ player: "kira", action: "revoke_skills" })).rejects.toThrow(/needs prefixes/);
    await expect(server.gm.player({ player: "kira", action: "revoke_skills", prefixes: "combat" })).resolves.toBeTypeOf("string");
    await expect(server.gm.player({ player: "kira", action: "revoke_skills", prefixes: "comb" })).rejects.toThrow(/bad prefix "comb"/);
    const text = await server.gm.player({ player: "kira", action: "revoke_skills", prefixes: "Combat_Marksman, outdoors_scout" });
    expect(calls.at(-1)).toMatchObject({ method: "act", params: { action: "revoke_skills", prefixes: "combat_marksman,outdoors_scout" } });
    expect(text).toContain("revoke_skills kira prefixes combat_marksman,outdoors_scout");
  });

  it("catalog retries without spaces", async () => {
    const { server } = await boot();
    const text = await server.catalog("dlt 20", "item", undefined);
    expect(text).toBe('(no match for "dlt 20"; showing matches for "dlt20")\n[item] 1 match(es); use as grant kind=static_item name=<name>\n  weapon_rifle_dlt20_x  | DLT-20 | weapon');
    expect(await server.catalog("womp rat", "item", undefined)).toBe('(no item matches "womp rat" or "womprat")');
  });
});
