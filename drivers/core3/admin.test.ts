import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply, type FakeContainer, type FakeDocker } from "../../packages/docker-engine/fake-docker.ts";
import { CORE3_FAKE_DOCKER, TEST_CONFIG } from "./test-config.ts";
import { registerDm as register } from "../../plugins/swg-emu-precu/register.ts";
import { CLASSES, GLOBALS, INDEX } from "./lint.fixture.ts";
import {
  BACKUP_MAX_AGE_MS,
  createServer,
  dockerSince,
  LUA_API_CACHE_MS,
  manualClock,
  Refusal,
  resolveSince,
  SCRIPT_USAGE,
  type SwgSettings,
} from "./server.ts";
import { createTools, resolveSettings } from "./tools.ts";

const AGENT_DIR = TEST_CONFIG.agentScriptsDir;
const STARTED = "2026-12-11T00:00:00.123456789Z";
const CLOCK_START = "2026-12-11T00:00:00.000Z";
const T_AFTER = "2026-12-11T00:00:01.000000000Z";

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (closers.length) {
    const close = closers.pop();
    if (close) await close();
  }
});

function running(extra: Partial<FakeContainer> = {}): FakeContainer {
  return { status: "running", startedAt: STARTED, restarts: 0, image: "ghcr.example/core3:1", ...extra };
}

const NOBODY = JSON.stringify({ countPlayers: 0, uptime_secs: 60, clients: [] });

async function boot(opts: {
  server?: FakeContainer;
  db?: FakeContainer;
  settings?: Partial<SwgSettings>;
} = {}) {
  const engine: FakeDocker = await startFakeDocker(CORE3_FAKE_DOCKER);
  closers.push(() => engine.close());
  const core = opts.server ?? running();
  const db = opts.db ?? running({ image: "mariadb:10.11" });
  engine.set("game", core);
  engine.set("game-db", db);
  const settings: SwgSettings = {
    ...resolveSettings(TEST_CONFIG),
    socketPath: engine.socketPath,
    requestTimeoutMs: 5_000,
    ...opts.settings,
  };
  const clock = manualClock(CLOCK_START);
  const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: settings.requestTimeoutMs });
  const server = createServer(settings, docker, clock);
  return { engine, clock, settings, core, db, server, tools: () => createTools(settings, docker, clock) };
}

async function toolText(
  tools: ReturnType<typeof createTools>,
  name: string,
  params: Record<string, unknown> = {},
): Promise<string> {
  const tool = tools.find((item) => item.name === name);
  if (!tool) throw new Error(`missing tool ${name}`);
  const result = await tool.execute("1", params);
  return result.content[0]?.text ?? "";
}

function cmds(engine: FakeDocker, name = "game"): string[][] {
  return engine.execs.filter((e) => e.name === name).map((e) => e.cmd);
}

function consoleLines(engine: FakeDocker): string[] {
  return cmds(engine)
    .filter((c) => c[0] === "send-console")
    .map((c) => c[1] ?? "");
}

/**
 * A core3 container with a tiny filesystem for the agent directory and
 * /backups, answering the commands the plugin runs.
 */
function coreFs(opts: {
  files?: Record<string, string>;
  tar?: ExecReply;
  gzip?: ExecReply;
} = {}) {
  const files = new Map<string, string>(Object.entries(opts.files ?? {}));
  const bytes = new Map<string, Buffer>();
  const onExec = (cmd: string[], input: Buffer | undefined): ExecReply | undefined => {
    const [bin, ...rest] = cmd;
    if (bin === "sh" && rest[0] === "-c" && rest[1] === 'cat > "$1"') {
      const path = rest[3] ?? "";
      files.set(path, (input ?? Buffer.alloc(0)).toString("utf8"));
      bytes.set(path, input ?? Buffer.alloc(0));
      return { code: 0 };
    }
    if (bin === "ls" && rest[0] === "-1" && rest[1] === AGENT_DIR) {
      const names = [...files.keys()]
        .filter((p) => p.startsWith(`${AGENT_DIR}/`))
        .map((p) => p.slice(AGENT_DIR.length + 1))
        .sort();
      return { code: 0, stdout: names.length ? `${names.join("\n")}\n` : "" };
    }
    if (bin === "luac5.3") {
      const path = rest[1] ?? "";
      if ((files.get(path) ?? "").includes("SYNTAX_ERROR")) {
        return { code: 1, stderr: `luac5.3: ${path}:1: unexpected symbol near 'SYNTAX_ERROR'\n` };
      }
      return { code: 0 };
    }
    if (bin === "mv") {
      const [from = "", to = ""] = rest;
      const body = files.get(from);
      if (body === undefined) return { code: 1, stderr: `mv: cannot stat '${from}'` };
      files.delete(from);
      files.set(to, body);
      return { code: 0 };
    }
    if (bin === "rm" && rest[0] === "-f") {
      files.delete(rest[1] ?? "");
      return { code: 0 };
    }
    if (bin === "cat" && (rest[0] ?? "").startsWith(AGENT_DIR)) {
      const body = files.get(rest[0] ?? "");
      return body === undefined ? { code: 1, stderr: `cat: ${rest[0]}: No such file or directory` } : { code: 0, stdout: body };
    }
    if (bin === "mkdir") return { code: 0 };
    if (bin === "tar") return opts.tar ?? { code: 0 };
    if (bin === "gzip") return opts.gzip ?? { code: 0 };
    if (bin === "sh" && (rest[1] ?? "").startsWith('cd "$1"')) return { code: 0 };
    if (bin === "sh" && (rest[1] ?? "").startsWith("du -sh")) {
      return { code: 0, stdout: `40M\t${rest[3] ?? ""}\n\n2026-12-11T00-00-00-test/\n` };
    }
    return undefined;
  };
  return { files, bytes, onExec };
}

describe("docker client additions", () => {
  it("passes stdin to an exec and returns stdout bytes untouched", async () => {
    const engine = await startFakeDocker(CORE3_FAKE_DOCKER);
    closers.push(() => engine.close());
    const binary = Buffer.from([0x00, 0xff, 0xfe, 0x41, 0x0a]);
    engine.set("c", running({ onExec: (_cmd, input) => ({ code: 0, stdout: Buffer.concat([input ?? Buffer.alloc(0), binary]) }) }));
    const client = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5_000 });
    const r = await client.exec("c", ["cat"], undefined, { input: "hi " });
    expect(r.code).toBe(0);
    expect(r.stdoutBytes.equals(Buffer.concat([Buffer.from("hi "), binary]))).toBe(true);
    expect(engine.execs[0]?.input).toBe("hi ");
  });

  it("starts, stops and restarts, reports 304 as unchanged, and throws on an error", async () => {
    const engine = await startFakeDocker(CORE3_FAKE_DOCKER);
    closers.push(() => engine.close());
    engine.set("c", running());
    const client = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5_000 });
    expect(await client.lifecycle("c", "start")).toEqual({ changed: false });
    expect(await client.lifecycle("c", "stop", 300)).toEqual({ changed: true });
    expect(await client.lifecycle("c", "stop", 300)).toEqual({ changed: false });
    expect(await client.lifecycle("c", "restart", 300)).toEqual({ changed: true });
    expect(engine.lifecycle).toEqual(["start c", "stop c t=300", "stop c t=300", "restart c t=300"]);
    await expect(client.lifecycle("gone", "start")).rejects.toThrow(/docker start failed: HTTP 404: No such container: gone/);
  });
});

describe("precu_console", () => {
  it("sends one line and returns every log line within 5 s", async () => {
    const { server, engine, clock } = await boot({
      server: running({ logs: logFrames([{ ts: T_AFTER, text: "Available commands:" }, { ts: T_AFTER, text: "save" }]) }),
    });
    const before = clock.now();
    expect(await server.console("help", undefined)).toBe("Available commands:\nsave");
    expect(clock.now() - before).toBe(5_000);
    expect(consoleLines(engine)).toEqual(["help"]);
  });

  it("appends args with spaces and refuses whitespace, newlines, and shutdown before any call", async () => {
    const { server, engine } = await boot({ server: running({ logs: logFrames([]) }) });
    expect(await server.console("lookupcrc", ["0x12345678"])).toBe(
      "(no output within 5 s — check: precu_logs since=1m)",
    );
    expect(consoleLines(engine)).toEqual(["lookupcrc 0x12345678"]);
    const calls = engine.execs.length;
    await expect(server.console("say", ["two words"])).rejects.toThrow(/contains whitespace/);
    await expect(server.console("help\nsave", [])).rejects.toThrow("console commands are one line");
    await expect(server.console("shutdown 0", [])).rejects.toThrow(/use precu_restart action=stop/);
    await expect(server.console("  SHUTDOWN", [])).rejects.toThrow(Refusal);
    await expect(server.console("", [])).rejects.toThrow(/usage: console/);
    expect(engine.execs.length).toBe(calls);
  });
});

describe("precu_logs", () => {
  it("turns durations, Unix times and ISO times into an ISO since", () => {
    const now = Date.parse(CLOCK_START);
    expect(resolveSince("10m", now)).toBe("2026-12-10T23:50:00.000Z");
    expect(resolveSince("1h30m", now)).toBe("2026-12-10T22:30:00.000Z");
    expect(resolveSince("1.5s", now)).toBe("2026-12-10T23:59:58.500Z");
    expect(resolveSince(STARTED, now)).toBe(STARTED);
    expect(resolveSince("1796947200", now)).toBe("2026-12-11T00:00:00.000Z");
    expect(resolveSince("10 minutes", now)).toBeNull();
    expect(resolveSince("2026-12-11Tnope", now)).toBeNull();
  });

  it("defaults to 10m and 200 lines, filters with grep, keeps the tail", async () => {
    const lines = Array.from({ length: 5 }, (_, i) => ({ ts: T_AFTER, text: `line ${i}${i % 2 ? " ERROR" : ""}` }));
    const { server, engine } = await boot({ server: running({ logs: logFrames(lines) }) });
    expect(await server.logs({})).toBe(lines.map((l) => l.text).join("\n"));
    expect(engine.logQueries[0]).toBe(dockerSince("2026-12-10T23:50:00.000Z"));
    expect(await server.logs({ grep: "error", tail: 1 })).toBe("line 3 ERROR");
    expect(await server.logs({ grep: "nomatch" })).toBe("(nothing)");
  });

  it("refuses a bad since, tail, or grep", async () => {
    const { server, engine } = await boot();
    await expect(server.logs({ since: "yesterday" })).rejects.toThrow(/not a duration/);
    await expect(server.logs({ tail: 0 })).rejects.toThrow(/tail must be/);
    await expect(server.logs({ grep: "(" })).rejects.toThrow(/not a valid regular expression/);
    expect(engine.logQueries).toEqual([]);
  });
});

describe("precu_script", () => {
  async function withScripts(sources: Record<string, string>) {
    const dir = await mkdtemp(join(tmpdir(), "swg-emu-precu-scripts-"));
    closers.push(() => rm(dir, { recursive: true, force: true }));
    for (const [name, body] of Object.entries(sources)) await writeFile(join(dir, name), body);
    return dir;
  }

  it("put: luac check, install, regenerated init.lua, reloadscreenplays", async () => {
    const scriptsDir = await withScripts({ "Where.lua": "Where = {}\n" });
    const fs = coreFs({ files: { [`${AGENT_DIR}/Bag.lua`]: "Bag = {}\n", [`${AGENT_DIR}/init.lua`]: "-- old\n" } });
    const { server, engine } = await boot({ server: running({ onExec: fs.onExec }), settings: { scriptsDir } });
    expect(await server.script("put", "Where.lua")).toBe(
      [
        "installed Where.lua (11 bytes, syntax OK)",
        "init.lua includes 2 file(s); screenplays reload requested (Lua instances pick it up on their next call)",
      ].join("\n"),
    );
    expect(fs.files.get(`${AGENT_DIR}/Where.lua`)).toBe("Where = {}\n");
    expect(fs.files.get(`${AGENT_DIR}/init.lua`)).toBe(
      [
        "-- Generated by swg-emu-precu: includes every other .lua file in this directory.",
        'includeFile("../custom_scripts/agent/Bag.lua")',
        'includeFile("../custom_scripts/agent/Where.lua")',
        "",
      ].join("\n"),
    );
    expect(consoleLines(engine)).toEqual(["reloadscreenplays"]);
    expect([...fs.files.keys()].some((p) => p.startsWith("/tmp/"))).toBe(false);
  });

  it("put: a syntax error installs nothing and does not reload", async () => {
    const scriptsDir = await withScripts({ "Bad.lua": "SYNTAX_ERROR(\n" });
    const fs = coreFs();
    const { server, engine } = await boot({ server: running({ onExec: fs.onExec }), settings: { scriptsDir } });
    const err = await server.script("put", "Bad.lua").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Refusal);
    expect((err as Refusal).code).toBe(4);
    expect((err as Refusal).message).toBe(
      "Bad.lua: syntax error, NOT installed:\nluac5.3: Bad.lua:1: unexpected symbol near 'SYNTAX_ERROR'",
    );
    expect(fs.files.size).toBe(0);
    expect(consoleLines(engine)).toEqual([]);
  });

  it("put: refuses bad names, init.lua, and a missing source before writing", async () => {
    const scriptsDir = await withScripts({});
    const fs = coreFs();
    const { server, engine } = await boot({ server: running({ onExec: fs.onExec }), settings: { scriptsDir } });
    await expect(server.script("put", "../x.lua")).rejects.toThrow(/usage: script put/);
    await expect(server.script("put", "init.lua")).rejects.toThrow(/init.lua is generated/);
    await expect(server.script("put", "Nope.lua")).rejects.toThrow(/Nope.lua does not exist/);
    await expect(server.script("bogus", undefined)).rejects.toThrow(SCRIPT_USAGE);
    expect(engine.execs).toEqual([]);
  });

  it("sync: installs every good module, reports the bad, removes strays", async () => {
    const scriptsDir = await withScripts({
      "Roster.lua": "Roster = {}\n",
      "Bad.lua": "SYNTAX_ERROR\n",
      "notes.txt": "ignored",
      "init.lua": "-- ignored",
    });
    const fs = coreFs({ files: { [`${AGENT_DIR}/Old.lua`]: "Old = {}\n" } });
    const { server } = await boot({
      server: running({
        onExec: fs.onExec,
        logs: logFrames([{ ts: T_AFTER, text: "Error running file Roster.lua" }]),
      }),
      settings: { scriptsDir },
    });
    expect(await server.script("sync", undefined)).toBe(
      [
        "Bad.lua: syntax error, NOT installed:\nluac5.3: Bad.lua:1: unexpected symbol near 'SYNTAX_ERROR'",
        "installed Roster.lua (12 bytes, syntax OK)",
        "removed Old.lua (not in scripts/)",
        "init.lua includes 1 file(s); screenplays reload requested (Lua instances pick it up on their next call)",
        "Error running file Roster.lua",
        "NOT installed: Bad.lua",
      ].join("\n"),
    );
    expect([...fs.files.keys()].sort()).toEqual([`${AGENT_DIR}/Roster.lua`, `${AGENT_DIR}/init.lua`]);
  });

  const API_DIR = "/core3/bin/doc/lua-api";

  /** coreFs plus a Lua API reference under API_DIR, counting the reads of globals.json. */
  function withReference(fs: ReturnType<typeof coreFs>, opts: { missing?: boolean } = {}) {
    let reads = 0;
    const onExec = (cmd: string[], input: Buffer | undefined): ExecReply | undefined => {
      if (cmd[0] === "cat" && cmd[1] === `${API_DIR}/globals.json`) {
        reads++;
        if (opts.missing) return { code: 1, stderr: `cat: ${cmd[1]}: No such file or directory` };
        return { code: 0, stdout: JSON.stringify(GLOBALS) };
      }
      if (cmd[0] === "cat" && cmd[1] === `${API_DIR}/index.json`) return { code: 0, stdout: JSON.stringify(INDEX) };
      if (cmd[0] === "sh" && (cmd[2] ?? "").includes("destroys_database_rows") && cmd[4] === API_DIR) {
        return { code: 0, stdout: CLASSES.map((c) => `${JSON.stringify(c, null, 2)}\u001e`).join("") };
      }
      return fs.onExec(cmd, input);
    };
    return { onExec, reads: () => reads };
  }

  it("put: check warnings come before the install line in the tool output; the install goes ahead", async () => {
    const scriptsDir = await withScripts({
      "Ev.lua": "Ev = {}\nfunction Ev:run()\n  spawnMobile('a', 'b')\n  helperFromElsewhere(1)\n  CreatureObject(nil)\nend\n",
    });
    const fs = coreFs();
    const ref = withReference(fs);
    const { tools } = await boot({ server: running({ onExec: ref.onExec }), settings: { scriptsDir, luaApiDir: API_DIR } });
    const text = await toolText(tools(), "precu_script", { action: "put", name: "Ev.lua" });
    expect(text.split("\n").slice(0, 3)).toEqual([
      "Ev.lua:3: warning: spawnMobile() takes 8 or 9 arguments; this call passes 2 arguments",
      "Ev.lua:4: warning: helperFromElsewhere() is not a server global; fine if another screenplay defines it",
      "installed Ev.lua (101 bytes, syntax OK)",
    ]);
    expect(fs.files.has(`${AGENT_DIR}/Ev.lua`)).toBe(true);
  });

  it("put: a destructive call is refused before any write, with its line", async () => {
    const scriptsDir = await withScripts({ "Wipe.lua": "Wipe = {}\nfunction Wipe:run(o)\n  SceneObject(o):destroyObjectFromDatabase(true)\nend\n" });
    const fs = coreFs();
    const { server, engine, tools } = await boot({ server: running({ onExec: fs.onExec }), settings: { scriptsDir } });
    const err = await server.script("put", "Wipe.lua").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Refusal);
    expect((err as Refusal).code).toBe(4);
    expect((err as Refusal).message).toBe(
      'Wipe.lua: destroys database rows (line 3 :destroyObjectFromDatabase()), NOT installed. If that is intended, add the line "-- precu: allow-destructive" to the script and put it again.',
    );
    expect(await toolText(tools(), "precu_script", { action: "put", name: "Wipe.lua" })).toMatch(/^error: Wipe.lua: destroys database rows/);
    expect(engine.execs).toEqual([]);
    expect(fs.files.size).toBe(0);
  });

  it("put: a global flagged only for failure cleanup (giveItem) warns and installs", async () => {
    const body = "Give = {}\nfunction Give:run(inv)\n  giveItem(inv, 'object/x.iff', -1)\nend\n";
    const scriptsDir = await withScripts({ "Give.lua": body });
    const fs = coreFs();
    const ref = withReference(fs);
    const { server } = await boot({ server: running({ onExec: ref.onExec }), settings: { scriptsDir, luaApiDir: API_DIR } });
    const out = await server.script("put", "Give.lua");
    expect(out).toMatch(/giveItem\(\) can delete database rows/);
    expect(out).toMatch(/installed Give\.lua/);
    expect(fs.files.has(`${AGENT_DIR}/Give.lua`)).toBe(true);
  });

  it("put: without luaApiDir only the destructive scan runs, and nothing reads a reference", async () => {
    const scriptsDir = await withScripts({ "Free.lua": "Free = {}\nanythingAtAll(1, 2, 3)\ngiveItem(a, b, c)\n" });
    const fs = coreFs();
    const { server, engine } = await boot({ server: running({ onExec: fs.onExec }), settings: { scriptsDir } });
    expect((await server.script("put", "Free.lua")).split("\n")[0]).toBe("installed Free.lua (51 bytes, syntax OK)");
    expect(cmds(engine).some((c) => c.join(" ").includes("globals.json"))).toBe(false);
  });

  it("put: reads the reference once per 10 minutes", async () => {
    const scriptsDir = await withScripts({ "A.lua": "A = {}\n" });
    const fs = coreFs();
    const ref = withReference(fs);
    const { server, clock } = await boot({ server: running({ onExec: ref.onExec }), settings: { scriptsDir, luaApiDir: API_DIR } });
    await server.script("put", "A.lua");
    await server.script("put", "A.lua");
    expect(ref.reads()).toBe(1);
    await clock.sleep(LUA_API_CACHE_MS);
    await server.script("put", "A.lua");
    expect(ref.reads()).toBe(2);
  });

  it("put: an unreadable reference is a note, not a refusal", async () => {
    const scriptsDir = await withScripts({ "A.lua": "A = {}\nwhatever()\n" });
    const fs = coreFs();
    const ref = withReference(fs, { missing: true });
    const { server } = await boot({ server: running({ onExec: ref.onExec }), settings: { scriptsDir, luaApiDir: API_DIR } });
    const lines = (await server.script("put", "A.lua")).split("\n");
    expect(lines[0]).toMatch(/^check: could not read the Lua API reference in \/core3\/bin\/doc\/lua-api \(docker exec game exited 1: cat: .*\); only the destructive-call scan ran$/);
    expect(lines[1]).toBe("installed A.lua (18 bytes, syntax OK)");
  });

  it("sync: a refused module is skipped and reported, the others install with their warnings", async () => {
    const scriptsDir = await withScripts({
      "Good.lua": "Good = {}\nnotGlobal()\n",
      "Wipe.lua": "Wipe = {}\nx:destroyBuilding()\n",
    });
    const fs = coreFs({ files: { [`${AGENT_DIR}/Wipe.lua`]: "-- the old one\n" } });
    const ref = withReference(fs);
    const { server } = await boot({ server: running({ onExec: ref.onExec }), settings: { scriptsDir, luaApiDir: API_DIR } });
    expect(await server.script("sync", undefined)).toBe(
      [
        "Good.lua:2: warning: notGlobal() is not a server global; fine if another screenplay defines it",
        "installed Good.lua (22 bytes, syntax OK)",
        'Wipe.lua: destroys database rows (line 2 :destroyBuilding()), NOT installed. If that is intended, add the line "-- precu: allow-destructive" to the script and put it again.',
        "init.lua includes 2 file(s); screenplays reload requested (Lua instances pick it up on their next call)",
        "NOT installed: Wipe.lua",
      ].join("\n"),
    );
    expect(fs.files.get(`${AGENT_DIR}/Wipe.lua`)).toBe("-- the old one\n");
    expect(ref.reads()).toBe(1);
  });

  it("rm, list and cat", async () => {
    const scriptsDir = await withScripts({ "Bag.lua": "Bag = {}\n" });
    const fs = coreFs({ files: { [`${AGENT_DIR}/Bag.lua`]: "Bag = {}\n", [`${AGENT_DIR}/init.lua`]: "-- x\n" } });
    const { server } = await boot({ server: running({ onExec: fs.onExec }), settings: { scriptsDir } });
    expect(await server.script("list", undefined)).toBe("Bag.lua\ninit.lua");
    expect(await server.script("cat", "Bag.lua")).toBe("Bag = {}\n");
    await expect(server.script("cat", "Gone.lua")).rejects.toThrow(/docker exec game exited 1: cat:/);
    expect((await server.script("rm", "Bag.lua")).split("\n")[0]).toBe(
      "removed Bag.lua from the server — scripts/Bag.lua still exists; delete it too or the next sync reinstalls it",
    );
    expect(await server.script("list", undefined)).toBe("init.lua");
    await expect(server.script("rm", "init.lua")).rejects.toThrow(/usage: script rm/);
  });
});

describe("precu_sql", () => {
  it("runs mariadb inside the database container with the query on stdin", async () => {
    let seen: string[] = [];
    const db = running({
      onExec: (cmd, input) => {
        seen = cmd;
        const q = input?.toString("utf8") ?? "";
        if (q.startsWith("SELECT")) return { code: 0, stdout: "+---+\n| 1 |\n+---+\n" };
        if (q.startsWith("UPDATE")) return { code: 0 };
        return { code: 1, stderr: "ERROR 1064 (42000): You have an error in your SQL syntax" };
      },
    });
    const { server, engine } = await boot({ db });
    expect(await server.sql("SELECT 1")).toBe("+---+\n| 1 |\n+---+");
    expect(seen).toEqual(["sh", "-c", 'mariadb -u root -p"$MARIADB_ROOT_PASSWORD" --table swgemu']);
    expect(engine.execs[0]?.input).toBe("SELECT 1;");
    expect(await server.sql("UPDATE accounts SET admin_level=15;")).toBe("(ok, no rows)");
    expect(engine.execs[1]?.input).toBe("UPDATE accounts SET admin_level=15;");
    expect(await server.sql("BOGUS")).toBe(
      "ERROR 1064 (42000): You have an error in your SQL syntax\n(mariadb exited 1)",
    );
    await expect(server.sql("  ")).rejects.toThrow(/usage: sql/);
    expect(cmds(engine, "game")).toEqual([]);
  });
});

describe("precu_save", () => {
  it("stops at the backup-finished line and returns the ObjectManager lines", async () => {
    const { server, engine, clock } = await boot({
      server: running({
        logs: logFrames([
          { ts: T_AFTER, text: "ObjectManager saving 1234 objects" },
          { ts: T_AFTER, text: "ObjectManager backup finished" },
        ]),
      }),
    });
    const before = clock.now();
    expect(await server.save()).toBe("ObjectManager saving 1234 objects\nObjectManager backup finished");
    expect(clock.now() - before).toBe(500);
    expect(consoleLines(engine)).toEqual(["save"]);
  });
});

const SAVED = logFrames([{ ts: T_AFTER, text: "ObjectManager backup finished" }, { ts: T_AFTER, text: "READY" }]);
const DIR = "/backups/2026-12-11T00-00-00-before-x";

function dumpDb(reply: ExecReply = { code: 0, stdout: Buffer.from([0x2d, 0x2d, 0x20, 0xff, 0x00, 0x0a]) }) {
  return running({ image: "mariadb:10.11", onExec: (cmd) => (cmd[2]?.startsWith("mariadb-dump") ? reply : undefined) });
}

describe("precu_backup", () => {
  it("excludes __db.*, treats tar exit 1 as a warning when the archive reads back, and still dumps", async () => {
    const fs = coreFs({ tar: { code: 1, stderr: "tar: databases/x.db: file changed as we read it\n" } });
    const { server, engine } = await boot({ server: running({ onExec: fs.onExec, logs: SAVED }), db: dumpDb() });
    const text = await server.backup("before-x!");
    const core = cmds(engine);
    expect(core).toContainEqual(["mkdir", "-p", DIR]);
    expect(core).toContainEqual(["tar", "czf", `${DIR}/world.tgz`, "--exclude=__db.*", "-C", "/core3/bin", "databases"]);
    expect(core).toContainEqual(["gzip", "-t", `${DIR}/world.tgz`]);
    expect(fs.bytes.get(`${DIR}/swgemu.sql`)?.equals(Buffer.from([0x2d, 0x2d, 0x20, 0xff, 0x00, 0x0a]))).toBe(true);
    expect(core).toContainEqual(["sh", "-c", 'cd "$1" && ls -1d */ | sort | head -n -10 | xargs -r rm -rf', "sh", "/backups"]);
    expect(text).toContain(`backup ${DIR}`);
    expect(text).toContain("  save: ObjectManager backup finished");
    expect(text).toContain(
      "  world.tgz: ok, with a warning (tar exit 1, files changed while read): tar: databases/x.db: file changed as we read it",
    );
    expect(text).toContain("  swgemu.sql: ok (6 bytes)");
    expect(text).toContain("backup complete; newest 10 kept");
    expect(server.lastBackup()).toMatchObject({ dir: DIR, world: "warning", dump: "ok" });
  });

  it("fails the world part when tar exit 1 leaves an unreadable archive, still dumps, and does not prune", async () => {
    const fs = coreFs({ tar: { code: 1, stderr: "tar: changed" }, gzip: { code: 1, stderr: "gzip: unexpected end of file" } });
    const { server, engine } = await boot({ server: running({ onExec: fs.onExec, logs: SAVED }), db: dumpDb() });
    const text = await server.backup("before-x");
    expect(text).toContain("  world.tgz: FAILED (tar exit 1 and the archive does not read back: gzip: unexpected end of file): tar: changed");
    expect(text).toContain("  swgemu.sql: ok (6 bytes)");
    expect(text).toContain("backup INCOMPLETE");
    expect(cmds(engine).some((c) => (c[2] ?? "").startsWith('cd "$1"'))).toBe(false);
    expect(server.lastBackup()).toMatchObject({ world: "failed", dump: "ok" });
  });

  it("reports tar exit 2 and a failed dump separately", async () => {
    const fs = coreFs({ tar: { code: 2, stderr: "tar: databases: Cannot open" } });
    const { server, engine } = await boot({
      server: running({ onExec: fs.onExec, logs: SAVED }),
      db: dumpDb({ code: 2, stderr: "mariadb-dump: Got error: 1045" }),
    });
    const text = await server.backup(undefined);
    expect(text).toContain("backup /backups/2026-12-11T00-00-00\n");
    expect(text).toContain("  world.tgz: FAILED (tar exit 2): tar: databases: Cannot open");
    expect(text).toContain("  swgemu.sql: FAILED (mariadb-dump exit 2): mariadb-dump: Got error: 1045");
    expect(cmds(engine).some((c) => c[0] === "gzip")).toBe(false);
    expect(fs.files.has("/backups/2026-12-11T00-00-00/swgemu.sql")).toBe(false);
    expect(text).toContain("backup INCOMPLETE");
  });

  it("refuses on a stopped server without creating a folder", async () => {
    const fs = coreFs();
    const { tools, engine } = await boot({ server: running({ status: "exited", onExec: fs.onExec }) });
    expect(await toolText(tools(), "precu_backup", { label: "x" })).toBe(
      "error: game is exited; start it first (precu_restart action=start)",
    );
    expect(engine.execs).toEqual([]);
  });
});

describe("precu_restart", () => {
  async function bootRestart(opts: { who?: string; status?: string } = {}) {
    const fs = coreFs();
    return boot({
      server: running({
        status: opts.status ?? "running",
        whoJson: opts.who ?? NOBODY,
        logs: SAVED,
        onExec: fs.onExec,
      }),
      db: dumpDb(),
    });
  }

  it("refuses with players online, without touching the container", async () => {
    const who = JSON.stringify({ countPlayers: 1, clients: [{ firstName: "Lyra" }] });
    const { server, engine } = await bootRestart({ who });
    await server.backup("pre");
    await expect(server.restart("restart")).rejects.toThrow(
      "refused: 1 player(s) online (Lyra); restart needs nobody online",
    );
    expect(engine.lifecycle).toEqual([]);
  });

  it("refuses when who.json cannot be read", async () => {
    const { server, engine } = await boot({ server: running({ logs: SAVED }) });
    await expect(server.restart("stop")).rejects.toThrow(/cannot tell who is online/);
    expect(engine.lifecycle).toEqual([]);
  });

  it("refuses with no backup, an incomplete one, or one 15 minutes old", async () => {
    const none = await bootRestart();
    await expect(none.server.restart("stop")).rejects.toThrow(
      "refused: no backup taken by precu_backup since this server started; run precu_backup first (it must be complete and under 15 min old)",
    );

    const fs = coreFs({ tar: { code: 2, stderr: "boom" } });
    const broken = await boot({ server: running({ whoJson: NOBODY, logs: SAVED, onExec: fs.onExec }), db: dumpDb() });
    await broken.server.backup("pre");
    await expect(broken.server.restart("restart")).rejects.toThrow(/is incomplete/);

    const old = await bootRestart();
    await old.server.backup("pre");
    await old.clock.sleep(BACKUP_MAX_AGE_MS);
    await expect(old.server.restart("restart")).rejects.toThrow(/is 15 min old/);
    expect([...none.engine.lifecycle, ...broken.engine.lifecycle, ...old.engine.lifecycle]).toEqual([]);
  });

  it("restarts with nobody online and a fresh backup, then waits for READY", async () => {
    const { server, engine, clock, core } = await bootRestart();
    await server.backup("pre");
    await clock.sleep(BACKUP_MAX_AGE_MS - 60_000);
    // READY must be logged after the restart call to count.
    core.logs = logFrames([{ ts: new Date(clock.now() + 1000).toISOString(), text: "READY" }]);
    expect(await server.restart("restart")).toBe("game is READY");
    expect(engine.lifecycle).toEqual(["restart game t=300"]);
  });

  it("stops gracefully with the 300 s grace", async () => {
    const { server, engine } = await bootRestart();
    await server.backup("pre");
    expect(await server.restart("stop")).toBe("game stopped (graceful stop, up to 300 s)");
    expect(engine.lifecycle).toEqual(["stop game t=300"]);
  });

  it("starts a stopped server without the guard, and reports a TRE wait", async () => {
    const { server, engine } = await boot({
      server: running({
        status: "exited",
        logs: logFrames([{ ts: T_AFTER, text: "[entrypoint] waiting for TRE files: 3 of 51 missing" }]),
      }),
    });
    expect(await server.restart("start")).toBe(
      "[entrypoint] waiting for TRE files: 3 of 51 missing\ngame did not report READY within 10 min — precu_logs since=15m",
    );
    expect(engine.lifecycle).toEqual(["start game"]);
    expect(engine.execs).toEqual([]);
  });

  it("says a running server is already running on start, and refuses an unknown action", async () => {
    const { server, engine } = await bootRestart();
    expect(await server.restart("start")).toBe("game is already running");
    await expect(server.restart("reboot")).rejects.toThrow("usage: stop | start | restart");
    expect(engine.lifecycle).toEqual(["start game"]);
  });
});

describe("manifest", () => {
  it("lists exactly the registered tools", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../plugins/swg-emu-precu/openclaw.plugin.json", import.meta.url), "utf8")) as {
      contracts: { tools: string[] };
      configSchema: { properties: Record<string, unknown> };
    };
    const names: string[] = [];
    const api: OpenClawPluginApi = { registerTool: (t) => names.push(t.name) };
    register(api);
    expect(manifest.contracts.tools).toEqual(names);
    expect(Object.keys(manifest.configSchema.properties).sort()).toEqual(
      Object.keys(resolveSettings({ ...TEST_CONFIG, luaApiDir: "/core3/bin/doc/lua-api" })).sort(),
    );
  });

  it("ships the skills: one folder each, a SKILL.md whose name matches, a description, and only swg-emu-precu tools", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../plugins/swg-emu-precu/openclaw.plugin.json", import.meta.url), "utf8")) as {
      skills: string[];
      contracts: { tools: string[] };
    };
    expect(manifest.skills).toEqual(["./skills"]);
    const pkg = JSON.parse(readFileSync(new URL("../../plugins/swg-emu-precu/package.json", import.meta.url), "utf8")) as { files: string[] };
    expect(pkg.files).toContain("skills/");
    const root = new URL("../../plugins/swg-emu-precu/skills/", import.meta.url);
    const names = readdirSync(root).sort();
    expect(names).toEqual([
      "companions",
      "find-a-template",
      "game-master",
      "gear-a-character",
      "grant-skills",
      "scripts-and-safety",
      "server-events",
      "spawn-an-encounter",
      "teleport-and-locations",
    ]);
    for (const name of names) {
      const text = readFileSync(new URL(`./${name}/SKILL.md`, root), "utf8");
      const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
      expect(front, name).toMatch(new RegExp(`^name: ${name}$`, "m"));
      expect(front, name).toMatch(/^description: \S.{40,}$/m);
      for (const tool of text.match(/\bprecu_[a-z]+\b/g) ?? []) expect(manifest.contracts.tools, `${name}: ${tool}`).toContain(tool);
    }
  });
});
