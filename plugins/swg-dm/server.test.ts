import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { createDockerClient } from "./docker.ts";
import { logFrames, startFakeDocker, type FakeContainer, type FakeDocker } from "./fake-docker.ts";
import { parseLogLines, parseWho } from "./format.ts";
import register from "./index.ts";
import { createServer, dockerSince, LUA_USAGE, manualClock, Refusal, type SwgSettings } from "./server.ts";
import { createTools, resolveSettings } from "./tools.ts";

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
    image: "ghcr.example/swgprecu:1",
    ...extra,
  };
}

async function boot(opts: {
  server?: FakeContainer | "missing";
  db?: FakeContainer | "missing";
  settings?: Partial<SwgSettings>;
  clockStart?: string;
} = {}) {
  const engine: FakeDocker = await startFakeDocker();
  closers.push(() => engine.close());
  const serverSpec = opts.server === undefined ? running() : opts.server;
  const dbSpec = opts.db === undefined ? running({ image: "mariadb:11" }) : opts.db;
  if (serverSpec !== "missing") engine.set("swgprecu", serverSpec);
  if (dbSpec !== "missing") engine.set("swgprecu-db", dbSpec);
  const settings: SwgSettings = {
    ...resolveSettings(undefined),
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

const dele = {
  firstName: "Dele",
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
    const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
      name: string;
      version: string;
    };
    const manifest = JSON.parse(readFileSync(new URL("./openclaw.plugin.json", import.meta.url), "utf8")) as {
      id: string;
      version: string;
    };
    expect(pkg.name).toBe("openclaw-swg-dm");
    expect(manifest.id).toBe("swg-dm");
    expect(pkg.version).toBe("0.2.0");
    expect(manifest.version).toBe(pkg.version);
    expect(`openclaw-${manifest.id}-${manifest.version}.tgz`).toBe(`${pkg.name}-${pkg.version}.tgz`);
  });
});

describe("resolveSettings", () => {
  it("defaults container names and the swg.mjs timeouts, and ignores non-positive numbers", () => {
    expect(resolveSettings(undefined)).toEqual({
      serverContainer: "swgprecu",
      databaseContainer: "swgprecu-db",
      socketPath: "/var/run/docker.sock",
      requestTimeoutMs: 120_000,
      luaWaitMs: 15_000,
      pollIntervalMs: 500,
      scriptsDir: "/root/.openclaw/workspace-swgemu/scripts",
    });
    expect(
      resolveSettings({
        serverContainer: " game ",
        databaseContainer: "",
        socketPath: "/tmp/docker.sock",
        requestTimeoutMs: 0,
        luaWaitMs: 1000,
        pollIntervalMs: -5,
      }),
    ).toEqual({
      serverContainer: "game",
      databaseContainer: "swgprecu-db",
      socketPath: "/tmp/docker.sock",
      requestTimeoutMs: 120_000,
      luaWaitMs: 1000,
      pollIntervalMs: 500,
      scriptsDir: "/root/.openclaw/workspace-swgemu/scripts",
    });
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

describe("swg_status", () => {
  it("reports READY, the image, restarts, and who.json", async () => {
    const who = { countPlayers: 1, uptime_secs: 90, clients: [dele] };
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
        `swgprecu: running since ${STARTED}, 2 restarts`,
        "  image ghcr.example/swgprecu:1",
        "swgprecu-db: running",
        "  console: READY",
        "  online: 1 player(s), uptime 2 min",
      ].join("\n"),
    );
    expect(engine.inspects).toEqual(["swgprecu", "swgprecu-db"]);
    expect(engine.logQueries).toEqual([dockerSince(STARTED)]);
    expect(engine.execs).toEqual([{ name: "swgprecu", cmd: ["cat", "log/who.json"] }]);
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
      [`swgprecu: exited since ${STARTED}, 3 restarts`, "  image ghcr.example/swgprecu:1", "swgprecu-db: missing"].join(
        "\n",
      ),
    );
    expect(engine.logQueries).toEqual([]);
    expect(engine.execs).toEqual([]);
  });
});

describe("swg_online", () => {
  it("prints one structured line per player, or nobody online", async () => {
    const two = {
      countPlayers: 2,
      clients: [dele, { ...dele, firstName: "Lyra", accountID: 8, zone: "naboo", sessionSeconds: 5 }],
    };
    const { tools } = await boot({ server: running({ whoJson: JSON.stringify(two) }) });
    expect(await toolText(tools, "swg_online")).toBe(
      [
        "Dele  account=7 admin=15  tatooine x=1.5 y=-2  ip=10.0.0.8  session=42s",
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
      "log/who.json not readable yet (written every 15 s once the server is up)",
    );

    const bad = await boot({ server: running({ whoJson: "not-json" }) });
    await expect(bad.server.online()).rejects.toThrow(/not readable/);
    expect(parseWho("{}")).toBeNull();

    const stopped = await boot({ server: running({ status: "exited" }) });
    expect(await toolText(stopped.tools, "swg_online")).toBe(
      "error: swgprecu is exited; start it first (swg_restart action=start)",
    );
  });
});

describe("swg_lua", () => {
  it("sends runLuaFunction, stops at the result line, and keeps the matching lines", async () => {
    const { server, engine, clock } = await boot({
      settings: { luaWaitMs: 15_000, pollIntervalMs: 500 },
      server: running({
        logs: logFrames([
          { ts: T_AFTER, text: "zone noise" },
          { ts: T_AFTER, text: ">" },
          { ts: T_AFTER, text: "[SwgAgent] pong" },
          { ts: T_AFTER, text: "runLuaFunction SwgAgent:ping result=ok" },
        ]),
      }),
    });
    const before = clock.now();
    expect(await server.lua("ping", undefined)).toBe(
      ["[SwgAgent] pong", "runLuaFunction SwgAgent:ping result=ok"].join("\n"),
    );
    expect(clock.now() - before).toBe(500);
    expect(engine.execs).toEqual([{ name: "swgprecu", cmd: ["core3-console", "runLuaFunction SwgAgent:ping"] }]);
    expect(engine.upgrades).toBe(1);
  });

  it("prefixes SwgAgent unless the name already contains a colon, and joins args with colons", async () => {
    const { server, engine } = await boot({
      settings: { luaWaitMs: 1_000, pollIntervalMs: 1_000 },
      server: running({
        logs: logFrames([{ ts: T_AFTER, text: "runLuaFunction Mod:fn result=1" }]),
      }),
    });
    await server.lua("Mod:fn", ["a", "b"]);
    expect(engine.execs[0]?.cmd).toEqual(["core3-console", "runLuaFunction Mod:fn:a:b"]);
  });

  it("rejects a colon in an argument before touching the socket", async () => {
    const { server, engine } = await boot();
    await expect(server.lua("grantSkill", ["Dele", "bad:skill"])).rejects.toThrow(
      "argument \"bad:skill\" contains ':' — the console uses ':' as its separator",
    );
    expect(engine.inspects).toEqual([]);
    expect(engine.execs).toEqual([]);
  });

  it("returns the usage text when the name is missing, without a socket call", async () => {
    const { server, engine } = await boot();
    await expect(server.lua("", [])).rejects.toThrow(LUA_USAGE);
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
    expect(await toolText(tools, "swg_lua", { name: "ping" })).toBe(
      "error: swgprecu is missing; start it first (swg_restart action=start)",
    );
    expect(await toolText(tools, "swg_lua", { name: "ping", args: ["ok", 1] })).toBe(
      "error: argument at index 1 is not a string",
    );
    expect(engine.execs).toEqual([]);
  });
});

describe("register", () => {
  it("registers every tool as direct-only", () => {
    const names: string[] = [];
    const modes: Array<string | undefined> = [];
    const api: OpenClawPluginApi = {
      pluginConfig: { serverContainer: "game" },
      logger: { info: () => undefined },
      registerTool(tool) {
        names.push(tool.name);
        modes.push(tool.catalogMode);
      },
    };
    register(api);
    expect(names).toEqual([
      "swg_status",
      "swg_online",
      "swg_lua",
      "swg_console",
      "swg_logs",
      "swg_script",
      "swg_sql",
      "swg_save",
      "swg_backup",
      "swg_restart",
    ]);
    expect(modes).toEqual(names.map(() => "direct-only"));
    const lua = createTools(resolveSettings(undefined), createDockerClient({
      socketPath: "/var/run/docker.sock",
      timeoutMs: 1,
    })).find((tool) => tool.name === "swg_lua");
    expect(lua?.description).toContain("SwgAgent");
    expect(lua?.description).toContain("15 seconds");
    expect(lua?.description).toContain("':'");
  });
});
