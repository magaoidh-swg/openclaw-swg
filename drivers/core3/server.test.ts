import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type FakeContainer, type FakeDocker } from "../../packages/docker-engine/fake-docker.ts";
import { CORE3_FAKE_DOCKER, TEST_CONFIG, WHO_PATH } from "./test-config.ts";
import { parseLogLines, parseWho } from "./format.ts";
import { createServer, dockerSince, includePrefix, luaShow, luaUsage, manualClock, Refusal, type SwgSettings } from "./server.ts";
import { createTools, OPERATOR_BLOCKED, resolveSettings } from "./tools.ts";
import { asPerson } from "../../packages/core/approvals.ts";

const STARTED = "2026-12-11T00:00:00.123456789Z";
const T_BEFORE = "2026-12-11T00:00:00.000000000Z";
const T_AFTER = "2026-12-11T00:00:01.000000000Z";
const CLOCK_START = "2026-12-11T00:00:00.000Z";

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (closers.length) {
    const close = closers.pop();
    if (close) await close();
  }
});

function running(extra: Partial<FakeContainer> = {}): FakeContainer {
  return {
    status: "running",
    startedAt: STARTED,
    restarts: 0,
    image: "ghcr.example/core3:1",
    ...extra,
  };
}

async function boot(opts: {
  server?: FakeContainer | "missing";
  db?: FakeContainer | "missing";
  settings?: Partial<SwgSettings>;
  clockStart?: string;
} = {}) {
  const engine: FakeDocker = await startFakeDocker(CORE3_FAKE_DOCKER);
  closers.push(() => engine.close());
  const serverSpec = opts.server === undefined ? running() : opts.server;
  const dbSpec = opts.db === undefined ? running({ image: "mariadb:11" }) : opts.db;
  if (serverSpec !== "missing") engine.set("game", serverSpec);
  if (dbSpec !== "missing") engine.set("game-db", dbSpec);
  const settings: SwgSettings = {
    ...resolveSettings(TEST_CONFIG),
    socketPath: engine.socketPath,
    requestTimeoutMs: 5_000,
    ...opts.settings,
  };
  const clock = manualClock(opts.clockStart ?? CLOCK_START);
  const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: settings.requestTimeoutMs });
  return {
    engine,
    clock,
    settings,
    server: createServer(settings, docker, clock),
    tools: createTools(settings, docker, clock),
  };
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

const han = {
  firstName: "Han",
  accountID: 7,
  admin_level: 15,
  zone: "tatooine",
  worldPositionX: 1.5,
  worldPositionY: -2,
  ip: "10.0.0.8",
  sessionSeconds: 42,
};

describe("package identity", () => {
  it("packs to the tarball name deploy.sh builds from the plugin id", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../plugins/swg-emu-precu/package.json", import.meta.url), "utf8")) as {
      name: string;
      version: string;
    };
    const manifest = JSON.parse(readFileSync(new URL("../../plugins/swg-emu-precu/openclaw.plugin.json", import.meta.url), "utf8")) as {
      id: string;
      version: string;
    };
    expect(pkg.name).toBe("openclaw-swg-emu-precu");
    expect(manifest.id).toBe("swg-emu-precu");
    expect(pkg.version).toBe("0.8.0");
    expect(manifest.version).toBe(pkg.version);
    expect(`openclaw-${manifest.id}-${manifest.version}.tgz`).toBe(`${pkg.name}-${pkg.version}.tgz`);
  });
});

describe("resolveSettings", () => {
  it("has no deployment defaults: only Core3 and upstream-image conventions, and the timeouts", () => {
    expect(resolveSettings(undefined)).toEqual({
      socketPath: "/var/run/docker.sock",
      requestTimeoutMs: 120_000,
      luaWaitMs: 15_000,
      pollIntervalMs: 500,
      coreDir: "/core3/bin",
      databaseName: "swgemu",
      dbPasswordEnv: "MARIADB_ROOT_PASSWORD",
      luaCheck: "luac5.3",
      docsDir: "/core3/docs",
      evalDir: "/tmp/gm-eval",
      protectedCharacters: [],
      luaInterpreter: "lua5.3",
      approvalPolicy: {},
      approvalHours: { default: 24 },
      testCharacters: [],
      creditsCap: 10_000,
      bulkCount: 5,
      budgetCharacterDay: 100_000,
      budgetAgentDay: 300_000,
      tellIntake: "off",
      agentChatName: "GM",
      chatInsecure: false,
    });
  });

  it("trims strings, drops blanks, trailing slashes and non-positive numbers, and takes a console argv", () => {
    expect(
      resolveSettings({
        serverContainer: " game ",
        databaseContainer: "",
        socketPath: "/tmp/docker.sock",
        requestTimeoutMs: 0,
        luaWaitMs: 1000,
        pollIntervalMs: -5,
        consoleCommand: ["sh", "/opt/console.sh"],
        agentScriptsDir: "/srv/core3/scripts/custom_scripts/dm/",
        backupsDir: "  ",
        defaultLuaModule: "Dm:",
        coreDir: "/srv/core3/",
        luaApiDir: "/srv/core3/doc/lua-api/",
      }),
    ).toEqual({
      serverContainer: "game",
      socketPath: "/tmp/docker.sock",
      requestTimeoutMs: 120_000,
      luaWaitMs: 1000,
      pollIntervalMs: 500,
      consoleCommand: ["sh", "/opt/console.sh"],
      agentScriptsDir: "/srv/core3/scripts/custom_scripts/dm",
      defaultLuaModule: "Dm",
      coreDir: "/srv/core3",
      luaApiDir: "/srv/core3/doc/lua-api",
      databaseName: "swgemu",
      dbPasswordEnv: "MARIADB_ROOT_PASSWORD",
      luaCheck: "luac5.3",
      docsDir: "/core3/docs",
      evalDir: "/tmp/gm-eval",
      protectedCharacters: [],
      luaInterpreter: "lua5.3",
      approvalPolicy: {},
      approvalHours: { default: 24 },
      testCharacters: [],
      creditsCap: 10_000,
      bulkCount: 5,
      budgetCharacterDay: 100_000,
      budgetAgentDay: 300_000,
      tellIntake: "off",
      agentChatName: "GM",
      chatInsecure: false,
    });
    expect(resolveSettings({ consoleCommand: "send-console" }).consoleCommand).toEqual(["send-console"]);
    expect(resolveSettings({ consoleCommand: [] }).consoleCommand).toBeUndefined();
    expect(resolveSettings({ consoleCommand: ["ok", 1] }).consoleCommand).toBeUndefined();
  });

  it("derives the includeFile prefix from coreDir and agentScriptsDir", () => {
    expect(includePrefix("/core3/bin", "/core3/bin/scripts/custom_scripts/agent")).toBe("../custom_scripts/agent");
    expect(includePrefix("/srv/core3", "/srv/core3/scripts/screenplays/dm")).toBe("dm");
  });
});

describe("unconfigured plugin", () => {
  async function bare(settings: Partial<SwgSettings> = {}) {
    const engine = await startFakeDocker(CORE3_FAKE_DOCKER);
    closers.push(() => engine.close());
    engine.set("game", running({ whoJson: JSON.stringify({ countPlayers: 0, clients: [] }) }));
    const s: SwgSettings = { ...resolveSettings(undefined), socketPath: engine.socketPath, ...settings };
    const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5_000 });
    return { engine, tools: createTools(s, docker, manualClock(CLOCK_START)) };
  }

  it("refuses every tool that needs a missing key, naming the key, without a socket call", async () => {
    const { tools, engine } = await bare();
    const refusal = (key: string) => expect.stringMatching(new RegExp(`^error: ${key} is not set .*set it in the server's configuration$`));
    expect(await toolText(tools, "online")).toEqual(refusal("serverContainer"));
    expect(await toolText(tools, "find", { pattern: "x" })).toEqual(refusal("serverContainer"));
    expect(await toolText(tools, "lua", { name: "Mod:fn" })).toEqual(refusal("consoleCommand"));
    expect(await toolText(tools, "console", { command: "help" })).toEqual(refusal("consoleCommand"));
    expect(await toolText(tools, "logs")).toEqual(refusal("serverContainer"));
    expect(await toolText(tools, "script", { action: "list" })).toEqual(refusal("serverContainer"));
    expect(await toolText(tools, "sql", { query: "SELECT 1" })).toEqual(refusal("databaseContainer"));
    expect(await toolText(tools, "save")).toEqual(refusal("serverContainer"));
    expect(await toolText(tools, "backup")).toEqual(refusal("serverContainer"));
    expect(await toolText(tools, "restart", { action: "start" })).toEqual(refusal("serverContainer"));
    expect(engine.inspects).toEqual([]);
    expect(engine.execs).toEqual([]);
  });

  it("names the next missing key once the containers are set", async () => {
    const { tools, engine } = await bare({ serverContainer: "game", databaseContainer: "game-db" });
    expect(await toolText(tools, "online")).toMatch(/^error: onlineFile is not set/);
    expect(await toolText(tools, "script", { action: "list" })).toMatch(/agentScriptsDir is not set/);
    expect(await toolText(tools, "backup")).toMatch(/backupsDir is not set/);
    expect(await toolText(tools, "save")).toMatch(/consoleCommand is not set/);
    const put = await bare({ serverContainer: "game", agentScriptsDir: "/core3/bin/scripts/custom_scripts/agent" });
    expect(await toolText(put.tools, "script", { action: "put", name: "X.lua" })).toMatch(/scriptsDir is not set/);
    expect(engine.execs).toEqual([]);
    expect(put.engine.execs).toEqual([]);
  });

  it("refuses to stop a running server without onlineFile", async () => {
    const { tools, engine } = await bare({ serverContainer: "game" });
    expect(await asPerson("operator", () => toolText(tools, "restart", { action: "stop" }))).toBe(
      "error: refused: cannot tell who is online (config onlineFile is not set); stop needs nobody online",
    );
    expect(engine.lifecycle).toEqual([]);
  });

  it("status reports what it can", async () => {
    const none = await bare();
    expect(await toolText(none.tools, "status")).toBe(
      [
        "game server: not configured (set config serverContainer)",
        "database: not configured (set config databaseContainer)",
      ].join("\n"),
    );
    expect(none.engine.inspects).toEqual([]);

    const some = await bare({ serverContainer: "game" });
    expect(await toolText(some.tools, "status")).toBe(
      [
        `game: running since ${STARTED}`,
        "  image ghcr.example/core3:1",
        "database: not configured (set config databaseContainer)",
        "  console: starting (no READY line yet)",
        "  online: unknown (set config onlineFile)",
      ].join("\n"),
    );
    expect(some.engine.execs).toEqual([]);
  });
});

describe("defaultLuaModule", () => {
  it("unset: requires Module:function and refuses a bare name before any socket call", async () => {
    const { server, engine } = await boot({ settings: { defaultLuaModule: undefined } });
    await expect(server.lua("ping", [])).rejects.toThrow(
      /"ping" has no module and config defaultLuaModule is not set; call it as Module:ping/,
    );
    await expect(server.lua("", [])).rejects.toThrow(luaUsage());
    expect(engine.inspects).toEqual([]);
    expect(engine.execs).toEqual([]);
  });

  it("unset: runs Module:function and keeps only the generic lines", async () => {
    const { server, engine } = await boot({
      settings: { defaultLuaModule: undefined, luaWaitMs: 1_000, pollIntervalMs: 1_000 },
      server: running({
        logs: logFrames([
          { ts: T_AFTER, text: "[Dm] noise" },
          { ts: T_AFTER, text: "runLuaFunction Mod:fn result=1" },
        ]),
      }),
    });
    expect(await server.lua("Mod:fn", ["a"])).toBe("runLuaFunction Mod:fn result=1");
    expect(engine.execs[0]?.cmd).toEqual(["send-console", "runLuaFunction Mod:fn:a"]);
  });

  it("set: prefixes a bare name and keeps [Module] lines; the filter escapes the name", () => {
    expect(luaShow("Dm").test("[Dm] pong")).toBe(true);
    expect(luaShow().test("[Dm] pong")).toBe(false);
    expect(luaShow("A.B").test("[AxB] pong")).toBe(false);
    expect(luaShow("A.B").test("[A.B] pong")).toBe(true);
  });

  it("shapes the lua description", () => {
    const docker = createDockerClient({ socketPath: "/var/run/docker.sock", timeoutMs: 1 });
    const withModule = createTools(resolveSettings(TEST_CONFIG), docker).find((t) => t.name === "lua");
    const without = createTools(resolveSettings({ ...TEST_CONFIG, defaultLuaModule: undefined }), docker).find(
      (t) => t.name === "lua",
    );
    expect(withModule?.description).toContain("`name` becomes `Dm:<name>`");
    expect(without?.description).toContain("`name` must be `Module:function`");
    expect(without?.description).not.toContain("Dm");
  });
});

describe("parseLogLines", () => {
  it("drops blank lines, the console prompt, and lines from before since", () => {
    const stdout = [
      `${T_BEFORE} READY`,
      `${T_AFTER} kept`,
      `${T_AFTER} >`,
      `${T_AFTER} `,
      "not-a-timestamp",
    ].join("\n");
    const stderr = `${T_BEFORE} too-early-err\n${T_AFTER} from-stderr\n`;
    expect(parseLogLines(stdout + "\n", stderr, STARTED)).toEqual(["kept", "from-stderr"]);
  });

  it("concatenates stdout then stderr, so an earlier stderr line stays second", () => {
    expect(
      parseLogLines(
        "2026-12-11T00:00:02.000000000Z stdout-line\n",
        "2026-12-11T00:00:01.000000000Z stderr-line\n",
        "2026-12-11T00:00:00.000000000Z",
      ),
    ).toEqual(["stdout-line", "stderr-line"]);
  });
});

describe("dockerSince", () => {
  it("asks docker for one second before an ISO timestamp", () => {
    const exact = Date.parse(STARTED);
    expect(Number(dockerSince(STARTED))).toBe(Math.floor(exact / 1000) - 1);
  });
});

describe("status", () => {
  it("reports READY, the image, restarts, and who.json", async () => {
    const who = { countPlayers: 1, uptime_secs: 90, clients: [han] };
    const { server, engine } = await boot({
      server: running({
        restarts: 2,
        logs: logFrames([
          { ts: T_BEFORE, text: "READY" },
          { ts: T_AFTER, text: "READY" },
          { ts: T_AFTER, text: ">" },
        ]),
        whoJson: JSON.stringify(who),
      }),
    });
    expect(await server.status()).toBe(
      [
        `game: running since ${STARTED}, 2 restarts`,
        "  image ghcr.example/core3:1",
        "game-db: running",
        "  console: READY",
        "  online: 1 player(s), uptime 2 min",
      ].join("\n"),
    );
    expect(engine.inspects).toEqual(["game", "game-db"]);
    expect(engine.logQueries).toEqual([dockerSince(STARTED)]);
    expect(engine.execs).toEqual([{ name: "game", cmd: ["cat", WHO_PATH] }]);
  });

  it("says the console is still starting when READY is only from before this boot", async () => {
    const { server } = await boot({
      server: running({
        logs: logFrames([{ ts: T_BEFORE, text: "READY" }]),
      }),
    });
    const text = await server.status();
    expect(text).toContain("  console: starting (no READY line yet)");
    expect(text).not.toContain("online:");
  });

  it("does not read logs or who.json when the server is not running", async () => {
    const { server, engine } = await boot({
      server: running({ status: "exited", restarts: 3 }),
      db: "missing",
    });
    expect(await server.status()).toBe(
      [`game: exited since ${STARTED}, 3 restarts`, "  image ghcr.example/core3:1", "game-db: missing"].join(
        "\n",
      ),
    );
    expect(engine.logQueries).toEqual([]);
    expect(engine.execs).toEqual([]);
  });
});

describe("online", () => {
  it("prints one structured line per player, or nobody online", async () => {
    const two = {
      countPlayers: 2,
      clients: [han, { ...han, firstName: "Lyra", accountID: 8, zone: "naboo", sessionSeconds: 5 }],
    };
    const { tools } = await boot({ server: running({ whoJson: JSON.stringify(two) }) });
    expect(await toolText(tools, "online")).toBe(
      [
        "Han  account=7 admin=15  tatooine x=1.5 y=-2  ip=10.0.0.8  session=42s",
        "Lyra  account=8 admin=15  naboo x=1.5 y=-2  ip=10.0.0.8  session=5s",
      ].join("\n"),
    );

    const empty = await boot({ server: running({ whoJson: JSON.stringify({ countPlayers: 0, clients: [] }) }) });
    expect(await empty.server.online()).toBe("nobody online");
  });

  it("refuses when who.json is missing, invalid, or has no clients array", async () => {
    const missing = await boot({ server: running() });
    await expect(missing.server.online()).rejects.toThrow(Refusal);
    await expect(missing.server.online()).rejects.toThrow(
      `${WHO_PATH} not readable yet (the server writes it periodically once it is up)`,
    );

    const bad = await boot({ server: running({ whoJson: "not-json" }) });
    await expect(bad.server.online()).rejects.toThrow(/not readable/);
    expect(parseWho("{}")).toBeNull();

    const stopped = await boot({ server: running({ status: "exited" }) });
    expect(await toolText(stopped.tools, "online")).toBe(
      "error: game is exited; start it first (restart action=start)",
    );
  });
});

describe("lua", () => {
  it("sends runLuaFunction, stops at the result line, and keeps the matching lines", async () => {
    const { server, engine, clock } = await boot({
      settings: { luaWaitMs: 15_000, pollIntervalMs: 500 },
      server: running({
        logs: logFrames([
          { ts: T_AFTER, text: "zone noise" },
          { ts: T_AFTER, text: ">" },
          { ts: T_AFTER, text: "[Dm] pong" },
          { ts: T_AFTER, text: "runLuaFunction Dm:ping result=ok" },
        ]),
      }),
    });
    const before = clock.now();
    expect(await server.lua("ping", undefined)).toBe(
      ["[Dm] pong", "runLuaFunction Dm:ping result=ok"].join("\n"),
    );
    expect(clock.now() - before).toBe(500);
    expect(engine.execs).toEqual([{ name: "game", cmd: ["send-console", "runLuaFunction Dm:ping"] }]);
    expect(engine.upgrades).toBe(1);
  });

  it("prefixes Dm unless the name already contains a colon, and joins args with colons", async () => {
    const { server, engine } = await boot({
      settings: { luaWaitMs: 1_000, pollIntervalMs: 1_000 },
      server: running({
        logs: logFrames([{ ts: T_AFTER, text: "runLuaFunction Mod:fn result=1" }]),
      }),
    });
    await server.lua("Mod:fn", ["a", "b"]);
    expect(engine.execs[0]?.cmd).toEqual(["send-console", "runLuaFunction Mod:fn:a:b"]);
  });

  it("rejects a colon in an argument before touching the socket", async () => {
    const { server, engine } = await boot();
    await expect(server.lua("grantSkill", ["Han", "bad:skill"])).rejects.toThrow(
      "argument \"bad:skill\" contains ':' — the console uses ':' as its separator",
    );
    expect(engine.inspects).toEqual([]);
    expect(engine.execs).toEqual([]);
  });

  it("returns the usage text when the name is missing, without a socket call", async () => {
    const { server, engine } = await boot();
    await expect(server.lua("", [])).rejects.toThrow(luaUsage("Dm"));
    expect(engine.inspects).toEqual([]);
  });

  it("returns every line when none match the filter, and the 15s notice when nothing arrived", async () => {
    const unfiltered = await boot({
      settings: { luaWaitMs: 1_000, pollIntervalMs: 1_000 },
      server: running({ logs: logFrames([{ ts: T_AFTER, text: "READY" }]) }),
    });
    expect(await unfiltered.server.lua("ping", [])).toBe("READY");

    const quiet = await boot({
      settings: { luaWaitMs: 15_000, pollIntervalMs: 15_000 },
      server: running({ logs: logFrames([]) }),
    });
    expect(await quiet.server.lua("ping", [])).toBe("(no output in 15 s)");
  });

  it("surfaces a failed exec as text, and rejects a non-string argument", async () => {
    const { tools, engine } = await boot({ server: "missing" });
    expect(await toolText(tools, "lua", { name: "ping" })).toBe(
      "error: game is missing; start it first (restart action=start)",
    );
    expect(await toolText(tools, "lua", { name: "ping", args: ["ok", 1] })).toBe(
      "error: argument at index 1 is not a string",
    );
    expect(engine.execs).toEqual([]);
  });
});

describe("find", () => {
  const ROOT = "/core3/bin/scripts";

  it("runs grep -rnI -F with an argv and returns file:line: text relative to scripts/", async () => {
    const { tools, engine } = await boot({
      server: running({
        onExec: (cmd) =>
          cmd[0] === "grep"
            ? {
                code: 0,
                stdout:
                  `${ROOT}/object/weapon/ranged/rifle/rifle_t21.lua:43:object_weapon_ranged_rifle_rifle_t21 = object_weapon_ranged_rifle_shared_rifle_t21:new {\n` +
                  `${ROOT}/object/weapon/ranged/rifle/objects.lua:12:   \t  ObjectTemplates:addClientTemplate(x, "object/weapon/ranged/rifle/shared_rifle_t21.iff")   \n`,
              }
            : undefined,
      }),
    });
    const text = await toolText(tools, "find", { pattern: "rifle_t21", path: "object/weapon" });
    expect(engine.execs.map((e) => e.cmd)).toEqual([
      ["grep", "-rnI", "-F", "-e", "rifle_t21", "--", `${ROOT}/object/weapon`],
    ]);
    expect(text).toBe(
      "object/weapon/ranged/rifle/rifle_t21.lua:43: object_weapon_ranged_rifle_rifle_t21 = object_weapon_ranged_rifle_shared_rifle_t21:new {\n" +
        'object/weapon/ranged/rifle/objects.lua:12: ObjectTemplates:addClientTemplate(x, "object/weapon/ranged/rifle/shared_rifle_t21.iff")',
    );
  });

  it("uses -E for regex, searches the whole tree without a path, and keeps a leading dash as a pattern", async () => {
    const { tools, engine } = await boot({ server: running({ onExec: (cmd) => (cmd[0] === "grep" ? { code: 1 } : undefined) }) });
    expect(await toolText(tools, "find", { pattern: "-?mos_eisley", regex: true })).toBe(
      '(no match for "-?mos_eisley" under scripts/)',
    );
    expect(engine.execs[0]?.cmd).toEqual(["grep", "-rnI", "-E", "-e", "-?mos_eisley", "--", ROOT]);
  });

  it("caps the lines at max (default 50) and says how many more there were", async () => {
    const many = Array.from({ length: 60 }, (_, i) => `${ROOT}/a.lua:${i + 1}:line ${i + 1}`).join("\n");
    const { tools } = await boot({ server: running({ onExec: (cmd) => (cmd[0] === "grep" ? { code: 0, stdout: many } : undefined) }) });
    const def = (await toolText(tools, "find", { pattern: "line" })).split("\n");
    expect(def).toHaveLength(51);
    expect(def[49]).toBe("a.lua:50: line 50");
    expect(def[50]).toBe("(10 more line(s) not shown; narrow the pattern or path, or raise max)");
    const three = (await toolText(tools, "find", { pattern: "line", max: 3 })).split("\n");
    expect(three).toEqual(["a.lua:1: line 1", "a.lua:2: line 2", "a.lua:3: line 3", "(57 more line(s) not shown; narrow the pattern or path, or raise max)"]);
  });

  it("reports a grep error, and keeps partial matches when grep also failed somewhere", async () => {
    let reply: { code: number; stdout?: string; stderr?: string } = { code: 2, stderr: `grep: ${ROOT}/nope: No such file or directory` };
    const { tools } = await boot({ server: running({ onExec: (cmd) => (cmd[0] === "grep" ? reply : undefined) }) });
    expect(await toolText(tools, "find", { pattern: "x", path: "nope" })).toBe(
      `error: grep exited 2: grep: ${ROOT}/nope: No such file or directory`,
    );
    reply = { code: 2, stdout: `${ROOT}/a.lua:1:x\n`, stderr: "grep: b.lua: Permission denied" };
    expect(await toolText(tools, "find", { pattern: "x" })).toBe("a.lua:1: x\n(grep exited 2: grep: b.lua: Permission denied)");
  });

  it("refuses a bad pattern, path or max before any socket call", async () => {
    const { tools, engine } = await boot();
    expect(await toolText(tools, "find", {})).toMatch(/^error: usage: find <pattern>/);
    expect(await toolText(tools, "find", { pattern: "a\nb" })).toBe("error: pattern must be one line");
    expect(await toolText(tools, "find", { pattern: "a", path: "../etc" })).toBe('error: path "../etc" must not contain ..');
    expect(await toolText(tools, "find", { pattern: "a", path: "object/../../x" })).toMatch(/must not contain \.\./);
    expect(await toolText(tools, "find", { pattern: "a", path: "/etc" })).toMatch(/must be relative .* not absolute/);
    expect(await toolText(tools, "find", { pattern: "a", path: "a\nb" })).toBe("error: path must be one line");
    expect(await toolText(tools, "find", { pattern: "a", max: 0 })).toBe("error: max must be a whole number of lines, 1 or more");
    expect(await toolText(tools, "find", { pattern: "a", regex: "yes" })).toBe("error: regex must be true or false");
    expect(engine.execs).toEqual([]);
    expect(engine.inspects).toEqual([]);
  });
});

describe("the tools", () => {
  it("the operator's page runs none of the tools that run code on the game server or stop it", () => {
    const names = createTools(resolveSettings({}), createDockerClient({ socketPath: "/var/run/docker.sock", timeoutMs: 1 })).map((tool) => tool.name);
    expect(Object.keys(OPERATOR_BLOCKED).sort()).toEqual(["console", "eval", "lua", "override", "restart", "script"]);
    for (const name of Object.keys(OPERATOR_BLOCKED)) expect(names).toContain(name);
  });

  it("are these, by these names", () => {
    const names = createTools(resolveSettings({ serverContainer: "game" }), createDockerClient({ socketPath: "/var/run/docker.sock", timeoutMs: 1 })).map((tool) => tool.name);
    expect(names).toEqual([
      "inspect",
      "player",
      "grant",
      "spawn",
      "approval",
      "status",
      "find",
      "online",
      "lua",
      "console",
      "logs",
      "script",
      "sql",
      "read",
      "eval",
      "undo",
      "journal",
      "override",
      "tell",
      "save",
      "backup",
      "restart",
    ]);
    const lua = createTools(resolveSettings(TEST_CONFIG), createDockerClient({
      socketPath: "/var/run/docker.sock",
      timeoutMs: 1,
    })).find((tool) => tool.name === "lua");
    expect(lua?.description).toContain("Dm");
    expect(lua?.description).toContain("15 seconds");
    expect(lua?.description).toContain("':'");
  });
});
