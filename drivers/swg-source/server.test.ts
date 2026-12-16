import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply, type FakeContainer } from "../../packages/docker-engine/fake-docker.ts";
import { createServer, type NgeSettings } from "./server.ts";
import { createTools, resolveSettings } from "./tools.ts";

const STARTED = "2026-12-14T06:55:33.000000000Z";
const CONFIG = { serverContainer: "nge", databaseContainer: "nge-db", dbConnect: "u/p@localhost/FREEPDB1" };

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

const CHAT_LOG = [
  "2026-12-14 06:55:34,824 INFO  [default] Registrar listening @127.0.0.1:5000",
  "2026-12-14 06:55:35,000 INFO  [default] ROOM_ALREADYEXISTS SWG.swg.Tatooine",
  "2026-12-14 18:11:21,297 INFO  [default] LOGINAVATAR request received kira@SOE+SWG+swg",
].join("\n");

/** A cluster container answering like swgnge does, recording every exec. */
function cluster(execs: string[][], extra: Partial<FakeContainer> = {}): FakeContainer {
  return {
    status: "running",
    startedAt: STARTED,
    restarts: 0,
    image: "swgnge-swg:test",
    logs: logFrames([
      { ts: "2026-12-14T06:55:39.000000000Z", text: "Cluster swg is not ready for players." },
      { ts: "2026-12-14T06:56:04.000000000Z", text: "Cluster swg is ready for players." },
    ]),
    onExec(cmd): ExecReply | undefined {
      execs.push(cmd);
      if (cmd[0] === "sh" && cmd[2]?.includes("ServerConsole")) {
        const line = cmd[5];
        if (line === "runState") return { code: 0, stdout: "running" };
        if (line === "getPlanetServersCount") return { code: 0, stdout: "37" };
        if (line === "game enumerate") return { code: 0, stdout: "3, 202, 10.0.0.3, database\n43, 266, 10.0.0.3, rori\n44, 264, 10.0.0.3, tatooine\n" };
        return { code: 0, stdout: "" };
      }
      if (cmd[0] === "grep" && cmd.at(-1)?.endsWith("swgchat.log")) {
        return { code: 0, stdout: CHAT_LOG.split("\n").filter((l) => /Registrar|AVATAR/.test(l)).join("\n") };
      }
      if (cmd[0] === "tail" && cmd.at(-1)?.endsWith("swgchat.log")) return { code: 0, stdout: `${CHAT_LOG}\n` };
      if (cmd[0] === "sqlite3") return { code: 0, stdout: "1|SYSTEM\n4|kira\n" };
      if (cmd[0] === "awk") return { code: 0, stdout: "line one\nline two\n2\n" };
      if (cmd[0] === "grep") return { code: 0, stdout: "/swg-main/exe/linux/localOptions.cfg:3:xpMultiplier=10\n" };
      return undefined;
    },
    ...extra,
  };
}

function database(inputs: string[]): FakeContainer {
  return {
    status: "running",
    startedAt: STARTED,
    restarts: 0,
    image: "gvenzl/oracle-free:23-slim",
    onExec(cmd, input) {
      if (cmd[0] !== "sqlplus") return undefined;
      const text = input?.toString("utf8") ?? "";
      inputs.push(text);
      if (text.includes("from clock")) return { code: 0, stdout: "\nLAST_SAVE\n-------------------\n2026-12-14 18:58:27\n\n1 row selected.\n" };
      return { code: 0, stdout: "X\n-\n1\n" };
    },
  };
}

async function boot(opts: { settings?: Partial<NgeSettings>; server?: FakeContainer } = {}) {
  const engine = await startFakeDocker();
  closers.push(() => engine.close());
  const execs: string[][] = [];
  const sqlInputs: string[] = [];
  engine.set("nge", opts.server ?? cluster(execs));
  engine.set("nge-db", database(sqlInputs));
  const settings: NgeSettings = { ...resolveSettings(CONFIG), socketPath: engine.socketPath, requestTimeoutMs: 5_000, ...opts.settings };
  const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5_000 });
  return { engine, execs, sqlInputs, server: createServer(settings, docker, { now: () => Date.parse("2026-12-14T19:00:00Z") }) };
}

describe("nge driver", () => {
  it("status: containers, readiness, central, online, last save", async () => {
    const { server } = await boot();
    const text = await server.status();
    expect(text).toContain(`nge: running since ${STARTED}`);
    expect(text).toContain("nge-db: running");
    expect(text).toContain("cluster: ready");
    expect(text).toContain("central: running, 37 planet servers, 2 game servers");
    expect(text).toContain("online: 1 (kira)");
    expect(text).toContain("last world save: 2026-12-14 18:58:27");
  });

  it("status without config says what is missing and touches nothing", async () => {
    const { server, execs } = await boot({ settings: { serverContainer: undefined, databaseContainer: undefined } });
    const text = await server.status();
    expect(text).toContain("cluster: not configured");
    expect(text).toContain("database: not configured");
    expect(execs).toEqual([]);
  });

  it("online replays the chat log", async () => {
    const { server } = await boot();
    expect(await server.online()).toBe("1 online (chat log since 2026-12-14 06:55:34)\n  kira  since 2026-12-14 18:11:21");
  });

  it("console passes the line as an argument, never through the shell", async () => {
    const { server, execs } = await boot();
    expect(await server.console("game enumerate")).toContain("43, 266");
    const call = execs.at(-1) ?? [];
    expect(call.slice(0, 2)).toEqual(["sh", "-c"]);
    expect(call[5]).toBe("game enumerate");
    expect(call[2]).not.toContain("game enumerate");
    await expect(server.console("game any runScript a b c")).rejects.toThrow(/not a read-only console command/);
  });

  it("sql pipes a read-only script to sqlplus and refuses writes before any exec", async () => {
    const { server, sqlInputs } = await boot();
    expect(await server.sql("select 1 x from dual;")).toContain("1");
    expect(sqlInputs.at(-1)).toContain("set transaction read only;\nselect 1 x from dual;\nrollback;");
    const before = sqlInputs.length;
    await expect(server.sql("drop table players")).rejects.toThrow(/SELECT or WITH/);
    expect(sqlInputs.length).toBe(before);
  });

  it("logs: server and chat sources", async () => {
    const { server } = await boot();
    expect(await server.logs({ since: "24h" })).toBe("Cluster swg is not ready for players.\nCluster swg is ready for players.");
    const chat = await server.logs({ source: "chat" });
    expect(chat).toContain("LOGINAVATAR");
    expect(chat).not.toContain("ROOM_ALREADYEXISTS");
    await expect(server.logs({ source: "oracle" })).rejects.toThrow(/source must be/);
    await expect(server.logs({ since: "1d" })).rejects.toThrow(/not a duration/);
  });

  it("find and read stay inside the allowed roots", async () => {
    const { server, execs } = await boot();
    expect(await server.find({ pattern: "xpMultiplier", path: "exe/linux" })).toBe("exe/linux/localOptions.cfg:3: xpMultiplier=10");
    expect(execs.at(-1)?.at(-1)).toBe("/swg-main/exe/linux");
    await expect(server.find({ pattern: "x", path: "../etc" })).rejects.toThrow(/\.\./);
    expect(await server.read("exe/linux/localOptions.cfg", 1, 10)).toBe("exe/linux/localOptions.cfg lines 1-2 of 2\n1  line one\n2  line two");
    await expect(server.read("chat/var/stationapi/stationchat.db", 1, 10)).rejects.toThrow(/must be under/);
  });

  it("save refuses: the NGE console has no save", async () => {
    const { server } = await boot();
    await expect(server.save()).rejects.toThrow(/not available yet/);
  });
});

describe("tools", () => {
  it("serves the documented tool list, in order", () => {
    const names = createTools(resolveSettings(CONFIG), createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 })).map((t) => t.name);
    expect(names).toEqual([
      "nge_status", "nge_online", "nge_logs", "nge_console", "nge_sql", "nge_find", "nge_read", "nge_catalog", "nge_grant", "nge_inspect", "nge_quest",
      "nge_faction", "nge_badge", "nge_collection", "nge_objvar", "nge_inventory", "nge_lots", "nge_broadcast", "nge_player", "nge_spawn", "nge_undo", "nge_journal", "nge_tell", "nge_events", "nge_canon", "nge_draft", "nge_activity", "nge_story", "nge_arc", "nge_stop", "nge_world", "nge_news", "nge_history", "nge_situation", "nge_scene", "nge_actor", "nge_scene_events", "nge_narrate", "nge_chronicle", "nge_prop", "nge_qatool", "nge_eval", "nge_backup", "nge_restart", "nge_approval", "nge_ticket", "nge_guide",
    ]);
  });
});
