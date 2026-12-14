// The bridge verbs, journal, backup and restart against a fake Docker engine
// that answers the console line the way script.magaoidh.agent will
// (swg-ops docs/nge-agent-bridge-protocol.md) and keeps agent-events.jsonl.
import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply, type FakeContainer } from "../../../packages/docker-engine/fake-docker.ts";
import { createServer, type NgeSettings } from "./server.ts";
import { createTailer } from "./tail.ts";
import { resolveSettings } from "./tools.ts";

const STARTED = "2026-12-14T06:55:33.000000000Z";
const NOW = Date.parse("2026-12-14T21:00:00Z");
const EVENTS = "/swg-main/exe/linux/logs/agent-events.jsonl";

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

function boot(opts: { script?: Script; settings?: Partial<NgeSettings>; chatLog?: string; dirExists?: boolean; expdpCode?: number } = {}) {
  return (async () => {
    const engine = await startFakeDocker();
    closers.push(() => engine.close());
    const calls: BridgeCall[] = [];
    const events = new FakeFile();
    const expdp: string[][] = [];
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
      onExec(cmd): ExecReply | undefined {
        if (cmd[0] === "sh" && cmd[2]?.includes("ServerConsole")) {
          const line = cmd[5] ?? "";
          const m = /^game any runScript magaoidh\.agent (\w+) (.*)$/.exec(line);
          if (!m) return { code: 0, stdout: "" };
          const params = Object.fromEntries(new URLSearchParams((m[2] ?? "").replace(/\+/g, "%2B")));
          const call = { method: m[1] ?? "", params };
          calls.push(call);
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
        if (cmd[0] === "grep" && cmd.at(-1)?.endsWith(".tab")) {
          if (!cmd.at(-1)?.endsWith("master_item.tab")) return { code: 1 };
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
    return { engine, server, calls, events, expdp, docker, advance: (ms: number) => (now += ms) };
  })();
}

describe("bridge calls", () => {
  it("encodes the query, waits for the result, journals object ids", async () => {
    const { server, calls, engine } = await boot();
    const text = await server.gm.grant({ player: "Kira", kind: "static_item", name: "weapon_rifle_dlt20_x", count: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "grant", params: { player: "kira", kind: "static_item", name: "weapon_rifle_dlt20_x", count: "2" } });
    const id = calls[0]?.params.id ?? "";
    expect(text).toContain(`grant ${id} accepted: static_item weapon_rifle_dlt20_x x2 to kira`);
    expect(text).toContain("objects=9001,9002");
    expect(text).toContain(`nge_undo id=${id}`);
    // The console line travels as one argument, never through the shell.
    const exec = engine.execs.find((e) => e.cmd[2]?.includes("ServerConsole"));
    expect(exec?.cmd[5]).toMatch(/^game any runScript magaoidh\.agent grant id=/);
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
    await expect(server.bridge("ping", {})).rejects.toThrow(/no bridge reply .* Is the magaoidh dsrc bridge deployed/);
  });

  it("a late result: the wait gives up, undo finds the objects in the events file later", async () => {
    let withhold = true;
    const { server, calls, events } = await boot({
      script: (c) => ({ reply: `OK ${c.params.id} accepted`, result: withhold ? null : { ok: true, detail: "destroyed" } }),
    });
    const text = await server.gm.spawn({ player: "kira", mobile: "krayt_dragon", count: 3 });
    expect(text).toMatch(/no result within 2 s/);
    const id = calls[0]?.params.id ?? "";
    expect(await server.gm.undo(undefined)).toMatch(/cannot undo .* yet/);
    events.append(JSON.stringify({ ts: "2026-12-14T21:00:05Z", type: "result", id, ok: true, objects: ["77", "78", "79"] }));
    withhold = false;
    const undo = await server.gm.undo(id);
    expect(calls.at(-1)).toMatchObject({ method: "destroy", params: { oids: "77,78,79" } });
    expect(undo).toContain("destroy 77,78,79");
    expect(await server.gm.undo(undefined)).toMatch(/nothing to undo/);
  });
});

describe("guards", () => {
  it("protected characters need confirmed_by_owner", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.grant({ player: "tobin", kind: "frog" })).rejects.toThrow(/protected character/);
    await expect(server.gm.player({ player: "Tobin", action: "warp", scene: "naboo", x: 1, z: 2 })).rejects.toThrow(/protected/);
    await expect(server.gm.spawn({ player: "tobin", mobile: "rancor" })).rejects.toThrow(/protected/);
    expect(calls).toHaveLength(0);
    await server.gm.grant({ player: "tobin", kind: "frog", confirmed_by_owner: true });
    expect(calls).toHaveLength(1);
  });

  it("bulk grants and big credit grants need confirmed_by_owner; hard caps hold", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.grant({ player: "kira", kind: "static_item", name: "x", count: 11 })).rejects.toThrow(/bulk grant/);
    await expect(server.gm.grant({ player: "kira", kind: "credits", count: 2_000_000 })).rejects.toThrow(/above the cap/);
    await expect(server.gm.grant({ player: "kira", kind: "template", name: "object/x.iff", count: 101, confirmed_by_owner: true })).rejects.toThrow(/1 to 100/);
    await expect(server.gm.spawn({ player: "kira", mobile: "rancor", count: 21 })).rejects.toThrow(/1 to 20/);
    await expect(server.gm.grant({ player: "kira", kind: "wand" })).rejects.toThrow(/kind must be one of/);
    await expect(server.gm.grant({ player: "kira", kind: "skill", name: "a b" })).rejects.toThrow(/needs name/);
    await expect(server.gm.player({ player: "kira", action: "warp", scene: "naboo" })).rejects.toThrow(/warp needs x/);
    await expect(server.gm.grant({ player: "kira; rm", kind: "frog" })).rejects.toThrow(/first name/);
    expect(calls).toHaveLength(0);
    await server.gm.grant({ player: "kira", kind: "credits", count: 2_000_000, confirmed_by_owner: true });
    expect(calls[0]?.params).toMatchObject({ kind: "credits", count: "2000000" });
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
    await expect(off.server.gm.qatool({ player: "kira", command: "heal" })).rejects.toThrow(/nge_qatool is off/);
  });

  it("long tells are split at 512 characters", async () => {
    const { server, calls } = await boot();
    expect(await server.gm.tell("kira", "y".repeat(1100))).toBe("sent 3 tell(s) to kira from Holocron");
    expect(calls.map((c) => c.params.text?.length)).toEqual([512, 512, 76]);
  });
});

describe("events and catalog", () => {
  it("nge_events filters by type and since", async () => {
    const { server, events } = await boot();
    events.append('{"ts":"2026-12-14T20:00:00Z","type":"login","player":"kira","oid":"1","scene":"tatooine"}');
    events.append("{torn");
    events.append('{"ts":"2026-12-14T20:55:00Z","type":"logout","player":"kira","oid":"1"}');
    expect(await server.events({ types: ["login"] })).toBe("2026-12-14T20:00:00Z login player=kira oid=1 scene=tatooine");
    expect(await server.events({ since: "10m" })).toBe("2026-12-14T20:55:00Z logout player=kira oid=1");
    await expect(server.events({ since: "yesterday" })).rejects.toThrow(/not a duration/);
  });

  it("nge_events with no file yet", async () => {
    const { server, events } = await boot();
    events.data = undefined;
    expect(await server.events({})).toMatch(/no events yet/);
  });

  it("nge_catalog returns names usable by nge_grant", async () => {
    const { server } = await boot();
    const text = await server.catalog("dlt20", undefined, undefined);
    expect(text).toBe("[item] 1 match(es); use as nge_grant kind=static_item name=<name>\n  weapon_rifle_dlt20_x  | DLT-20 | weapon");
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
    await expect(server.restart("stop")).rejects.toThrow(/no backup taken by nge_backup/);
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
