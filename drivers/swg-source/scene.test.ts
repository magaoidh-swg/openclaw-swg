// The scene verbs (scene, actor, narrate) and the scene event queue
// (scene_events) against a fake Docker engine that answers like script.gm.gm_bridge.
import { afterEach, describe, expect, it } from "vitest";
import { asPerson } from "../../packages/core/approvals.ts";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply, type FakeContainer } from "../../packages/docker-engine/fake-docker.ts";
import { createServer } from "./server.ts";
import { answerQuestRead } from "./quest-items.fixture.js";
import { helloTen } from "./hello.fixture.ts";
import { resolveSettings } from "./tools.ts";

const NOW = Date.parse("2026-12-16T12:00:00Z");
let tick = NOW;

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

interface Call {
  method: string;
  params: Record<string, string>;
}

async function boot(result: (c: Call) => Record<string, unknown> | null = (c) => ({ ok: true, detail: `${c.method} done`, objects: c.method === "scene" ? ["501", "502"] : undefined })) {
  const engine = await startFakeDocker();
  closers.push(() => engine.close());
  const calls: Call[] = [];
  let file = Buffer.alloc(0);
  const append = (o: Record<string, unknown>) => {
    file = Buffer.concat([file, Buffer.from(`${JSON.stringify({ ts: new Date(NOW).toISOString(), ...o })}\n`)]);
  };
  const cluster: FakeContainer = {
    status: "running",
    startedAt: "2026-12-16T06:00:00.000000000Z",
    restarts: 0,
    image: "swgnge-swg:test",
    logs: logFrames([{ ts: "2026-12-16T06:01:00.000000000Z", text: "Cluster swg is ready for players." }]),
    onExec(cmd): ExecReply | undefined {
      const table = answerQuestRead(cmd, (relative) => `/swg-main/${relative}`);
      if (table) return table;
      if (cmd[0] === "sh" && /cat > |javac|keep=/.test(cmd[2] ?? "")) return { code: 0, stdout: "" };
      if (cmd[0] === "sh" && cmd[2]?.includes("ServerConsole")) {
        const m = /^game any runScript gm\.gm_bridge (\w+) (.*)$/.exec(cmd[5] ?? "");
        if (!m) return { code: 0, stdout: "" };
        const params = Object.fromEntries(new URLSearchParams((m[2] ?? "").replace(/\+/g, "%2B")));
        const call = { method: m[1] ?? "", params };
        // the bridge this service speaks; not one of the calls a test counts
        if (call.method === "hello") return { code: 0, stdout: `${helloTen(params.id)}\n` };
        if (call.method === "eval" && params.xp_rates === "1") {
          append({ type: "result", id: params.id, ok: true, detail: "xpRates=1,15,none" });
          return { code: 0, stdout: `OK ${params.id} accepted\n` };
        }
        // the ping that asks whether the game is up before its hello: not one of the calls a test counts
        if (call.method === "ping") return { code: 0, stdout: `OK ${params.id} pong\n` };
        calls.push(call);
        const r = result(call);
        if (r) append({ type: "result", id: params.id, ...r });
        return { code: 0, stdout: `OK ${params.id} accepted\n` };
      }
      if (cmd[0] === "sh" && cmd[2]?.includes("SIZE")) {
        const offset = Number(cmd[5]);
        const body = offset < file.length ? file.subarray(offset, offset + Number(cmd[6])) : Buffer.alloc(0);
        return { code: 0, stdout: Buffer.concat([Buffer.from(`SIZE ${file.length} 100\n`), body]) };
      }
      return undefined;
    },
  };
  engine.set("nge", cluster);
  const settings = resolveSettings({ serverContainer: "nge", socketPath: engine.socketPath, protectedCharacters: ["tobin"], resultWaitMs: 2000, pollIntervalMs: 5 });
  const server = createServer(settings, createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5000 }), { now: () => (tick += 100) });
  return { server, calls, append };
}

describe("scene", () => {
  it("spawns holding actors and journals them so undo removes them", async () => {
    const { server, calls } = await boot();
    const text = await server.gm.scene({ player: "Kira", scene: "alley-ambush", mobile: "thug", count: 2, name: "Dune Cutter" });
    // what its creatures pay is sent every time: no loot and the game's own experience unless the call says (#566)
    expect(calls.find((c) => c.method === "scene")).toMatchObject({ method: "scene", params: { player: "kira", scene: "alley-ambush", mobile: "thug", count: "2", radius: "6", minutes: "30", hold: "1", name: "Dune Cutter", loot: "none", xp: "stock" } });
    expect(text).toContain("objects=501,502");
    expect(text).toContain("undo with undo");
    await server.gm.undo(undefined);
    expect(calls.at(-1)).toMatchObject({ method: "destroy", params: { oids: "501,502" } });
  });

  it("refuses a bad scene id, too many actors, and a protected character", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.scene({ player: "kira", scene: "Alley Ambush", mobile: "thug" })).rejects.toThrow(/scene: a short id/);
    await expect(server.gm.scene({ player: "kira", scene: "a", mobile: "thug", count: 7 })).rejects.toThrow(/1 to 6/);
    await expect(server.gm.scene({ player: "tobin", scene: "a", mobile: "thug" })).rejects.toThrow(/protected/);
    expect(calls).toHaveLength(0);
  });
});

describe("actor", () => {
  it("sends one action and returns the actor's answer, unjournalled", async () => {
    const { server, calls } = await boot(() => ({ ok: true, detail: "said" }));
    expect(await server.gm.actor({ actor: "501", do: "say", text: "Keep your voice down.", target: "Kira" })).toBe("said");
    expect(calls[0]).toMatchObject({ method: "actor", params: { oid: "501", do: "say", text: "Keep your voice down.", target: "kira" } });
    expect(server.gm.journalEntries()).toHaveLength(0);
  });

  it("validates each action before anything is sent", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.actor({ actor: "abc", do: "say", text: "x" })).rejects.toThrow(/object id/);
    await expect(server.gm.actor({ actor: "501", do: "dance" })).rejects.toThrow(/do must be one of/);
    await expect(server.gm.actor({ actor: "501", do: "attack" })).rejects.toThrow(/needs target/);
    await expect(server.gm.actor({ actor: "501", do: "attack", target: "tobin" })).rejects.toThrow(/protected/);
    await expect(server.gm.actor({ actor: "501", do: "say", text: "a\nb" })).rejects.toThrow(/one line/);
    await expect(server.gm.actor({ actor: "501", do: "emote", text: "Wave!" })).rejects.toThrow(/animation name/);
    await expect(server.gm.actor({ actor: "501", do: "move" })).rejects.toThrow(/target .* or dx\/dz/);
    await expect(server.gm.actor({ actor: "501", do: "react", when: "half" })).rejects.toThrow(/text .* then/);
    await expect(server.gm.actor({ actor: "501", do: "react", when: "defeated", then: "flee" })).rejects.toThrow(/only text/);
    expect(calls).toHaveLength(0);
  });

  it("passes a reaction and a move through", async () => {
    const { server, calls } = await boot();
    await server.gm.actor({ actor: "501", do: "react", when: "half", text: "I yield!", then: "flee" });
    await server.gm.actor({ actor: "501", do: "move", dx: -5, dz: 10, run: true });
    expect(calls[0]?.params).toMatchObject({ do: "react", when: "half", then: "flee", text: "I yield!" });
    expect(calls[1]?.params).toMatchObject({ do: "move", dx: "-5", dz: "10", run: "1" });
  });

  it("reports the actor's refusal as an error", async () => {
    const { server } = await boot(() => ({ ok: false, detail: "target is not within 200 m of the actor" }));
    await expect(server.gm.actor({ actor: "501", do: "face", target: "kira" })).rejects.toThrow(/not within 200 m/);
  });
});

describe("narrate", () => {
  it("sends each kind with its own limits and journals it", async () => {
    const { server, calls } = await boot();
    await server.gm.narrate({ player: "kira", how: "message", text: "The alley is quiet again." });
    await server.gm.narrate({ player: "kira", how: "mail", title: "A warning", text: "They were listening." });
    await server.gm.narrate({ player: "kira", how: "comm", text: "Report to the garrison.", portrait: "object/mobile/dressed_imperial_officer_m.iff" });
    expect(calls[0]?.params).toMatchObject({ how: "message", text: "The alley is quiet again." });
    expect(calls[1]?.params).toMatchObject({ how: "mail", from: "Holocron", title: "A warning" });
    expect(calls[2]?.params).toMatchObject({ how: "comm", seconds: "12", portrait: "object/mobile/dressed_imperial_officer_m.iff" });
    expect(server.gm.journalEntries().map((e) => e.tool)).toEqual(["narrate", "narrate", "narrate"]);
  });

  it("refuses text that is too long, a multi-line message and a bad portrait", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.narrate({ player: "kira", how: "message", text: "x".repeat(401) })).rejects.toThrow(/1 to 400/);
    await expect(server.gm.narrate({ player: "kira", how: "message", text: "a\nb" })).rejects.toThrow(/one line/);
    await expect(server.gm.narrate({ player: "kira", how: "comm", text: "hi", portrait: "../etc/passwd" })).rejects.toThrow(/portrait/);
    await expect(server.gm.narrate({ player: "kira", how: "shout", text: "hi" })).rejects.toThrow(/how must be one of/);
    expect(calls).toHaveLength(0);
  });
});

describe("scene_events", () => {
  it("returns a scene's events once, keeps other scenes apart, and waits when there are none", async () => {
    const { server, append } = await boot();
    await server.gm.scene({ player: "kira", scene: "informant", mobile: "commoner" });
    append({ type: "scene", scene: "informant", actor: "501", kind: "heard", who: "Kira", text: "who sent you?" });
    append({ type: "scene", scene: "other", actor: "900", kind: "near", who: "Kira" });
    append({ type: "scene", scene: "informant", actor: "501", kind: "attacked", who: "Kira" });
    const first = await server.sceneEvents("informant", 0);
    expect(first.split("\n")).toHaveLength(2);
    expect(first).toContain('scene=informant actor=501 heard who=Kira "who sent you?"');
    expect(first).toContain("attacked who=Kira");
    expect(await server.sceneEvents("informant", 0)).toBe("(no events for scene informant in 0 s)");
    expect(await server.sceneEvents("other", 0)).toContain("actor=900 near");
  });

  it("refuses a bad scene id and a wait that is too long", async () => {
    const { server } = await boot();
    await expect(server.sceneEvents("Bad Id", 0)).rejects.toThrow(/scene id/);
    await expect(server.sceneEvents("informant", 600)).rejects.toThrow(/0 to 50/);
  });
});

describe("scene balance", () => {
  it("leaves level to the game (the character's own) and passes toughness", async () => {
    const { server, calls } = await boot();
    const text = await server.gm.scene({ player: "kira", scene: "duel", mobile: "bounty_hunter", toughness: "elite" });
    const sent = calls.find((c) => c.method === "scene");
    expect(sent?.params.level).toBeUndefined();
    expect(sent?.params.toughness).toBe("elite");
    expect(text).toContain("at the character's level elite");
    await expect(server.gm.scene({ player: "kira", scene: "duel", mobile: "bounty_hunter", toughness: "godlike" })).rejects.toThrow(/toughness must be one of/);
  });
});

describe("actor on an actor that is gone", () => {
  it("says so without sending, and treats leave as done", async () => {
    const { server, calls, append } = await boot();
    await server.gm.scene({ player: "kira", scene: "duel", mobile: "thug" });
    append({ type: "scene", scene: "duel", actor: "501", kind: "defeated", who: "Kira" });
    await server.sceneEvents("duel", 0);
    const sent = calls.length;
    await expect(server.gm.actor({ actor: "501", do: "say", text: "Still here?" })).rejects.toThrow(/actor 501 is gone \(it was defeated\)/);
    expect(await server.gm.actor({ actor: "501", do: "leave" })).toMatch(/already gone/);
    expect(calls).toHaveLength(sent);
  });

  it("explains an actor that never answers", async () => {
    const { server } = await boot(() => null);
    await expect(server.gm.actor({ actor: "999", do: "say", text: "Hello?" })).rejects.toThrow(/did not answer: it no longer exists/);
  });
});

describe("chronicle", () => {
  const quest = {
    player: "kira",
    action: "create",
    title: "The Well at Dusk",
    text: "Something has been taking water\nfrom the old well.",
    by: "Vess Tarkin",
    tasks: [
      { relic: "relic_comm_message_box", title: "A plea", text: "Read it.", message: "They come at dusk." },
      { relic: "relic_goto_global_generic", title: "Find the well", text: "Go east.", planet: "tatooine", x: 3900, z: -4600, place: "The Old Well" },
      { relic: "relic_destroy_tusken_raider", title: "Drive them off", text: "Defeat them.", count: 5 },
    ],
  };

  it("sends a draft, each task, then the start, and journals the quest once", async () => {
    const { server, calls } = await boot((c) => ({ ok: true, detail: `${c.params.action} done`, objects: c.params.action === "start" ? ["700"] : undefined }));
    const text = await server.gm.chronicle(quest);
    expect(calls.map((c) => c.params.action)).toEqual(["draft", "task", "task", "task", "start"]);
    expect(calls[0]?.params).toMatchObject({ title: "The Well at Dusk", by: "Vess Tarkin", text: "Something has been taking water from the old well." });
    expect(calls[2]?.params).toMatchObject({ relic: "relic_goto_global_generic", planet: "tatooine", x: "3900", z: "-4600", place: "The Old Well" });
    expect(calls[3]?.params).toMatchObject({ relic: "relic_destroy_tusken_raider", count: "5" });
    expect(text).toContain("objects=700");
    expect(server.gm.journalEntries().map((e) => e.tool)).toEqual(["chronicle"]);
  });

  it("stops at the task the game refuses and never starts", async () => {
    const { server, calls } = await boot((c) => (c.params.relic === "relic_goto_global_generic" ? { ok: false, detail: "relic: not a chronicle relic" } : { ok: true, detail: "ok" }));
    await expect(server.gm.chronicle(quest)).rejects.toThrow(/task 2 \(relic_goto_global_generic\) was refused, so nothing was created/);
    expect(calls.filter((c) => c.method === "chronicle").map((c) => c.params.action)).toEqual(["draft", "task", "task"]);
  });

  it("validates before sending anything", async () => {
    const { server, calls } = await boot();
    await expect(server.gm.chronicle({ ...quest, tasks: [] })).rejects.toThrow(/1 to 12 tasks/);
    await expect(server.gm.chronicle({ ...quest, title: "x".repeat(61) })).rejects.toThrow(/title/);
    await expect(server.gm.chronicle({ ...quest, tasks: [{ relic: "relic_goto_global_generic", title: "a", text: "b" }] })).rejects.toThrow(/task 1 planet/);
    await expect(server.gm.chronicle({ ...quest, tasks: [{ relic: "Bad Relic", title: "a", text: "b" }] })).rejects.toThrow(/task 1 relic/);
    await expect(server.gm.chronicle({ ...quest, player: "tobin" })).rejects.toThrow(/protected/);
    await expect(server.gm.chronicle({ player: "kira", action: "advance", chronicle: "abc" })).rejects.toThrow(/object id/);
    expect(calls).toHaveLength(0);
  });

  it("reads status, and advances or abandons one chronicle", async () => {
    const { server, calls } = await boot((c) => ({ ok: true, detail: `${c.params.action} done` }));
    expect(await server.gm.chronicle({ player: "kira", action: "status" })).toBe("status done");
    // a quest this server did not write: what completing it pays cannot be read, so the advance waits for a person (#543)
    await expect(server.gm.chronicle({ player: "kira", action: "advance", chronicle: "700" })).rejects.toThrow(/a quest this server did not write/);
    await asPerson("operator", () => server.gm.chronicle({ player: "kira", action: "advance", chronicle: "700" }));
    await server.gm.chronicle({ player: "kira", action: "abandon", chronicle: "700" });
    expect(calls.map((c) => `${c.params.action} ${c.params.oid ?? ""}`.trim())).toEqual(["status", "advance 700", "abandon 700"]);
  });
});

describe("situation", () => {
  it("returns the game's report, with the server's setting note when one is configured", async () => {
    const { server, calls } = await boot(() => ({ ok: true, detail: "WHERE\nplanet: tatooine\ncity: Mos Eisley" }));
    const text = await server.gm.situation({ player: "Kira", range: 32 });
    expect(calls[0]).toMatchObject({ method: "situation", params: { player: "kira", range: "32" } });
    // the report, then which zones are up: this made-up game lists none
    expect(text).toMatch(/^WHERE\nplanet: tatooine\ncity: Mos Eisley\nZONES\nup: none\nnot running now: /);
    expect(server.gm.journalEntries()).toHaveLength(0);
    await expect(server.gm.situation({ player: "kira", range: 500 })).rejects.toThrow(/16 to 128/);
  });
});

describe("chronicle waypoints and targets", () => {
  it("puts a waypoint and a chosen creature on a kill task, and wants the whole waypoint", async () => {
    const { server, calls } = await boot((c) => ({ ok: true, detail: "ok", objects: c.params.action === "start" ? ["700"] : undefined }));
    const base = { player: "kira", action: "create", title: "Raiders", text: "They are near.", by: "Vess Tarkin" };
    await server.gm.chronicle({ ...base, tasks: [{ relic: "relic_destroy_tusken_raider", title: "Drive them off", text: "At the gate.", count: 3, target: "tusken_raider", planet: "tatooine", x: 3620, z: -4790, place: "Raider Sighting" }] });
    expect(calls.filter((c) => c.method === "chronicle")[1]?.params).toMatchObject({ action: "task", target: "tusken_raider", planet: "tatooine", x: "3620", z: "-4790", place: "Raider Sighting", count: "3" });
    const sent = calls.length;
    await expect(server.gm.chronicle({ ...base, tasks: [{ relic: "relic_destroy_tusken_raider", title: "a", text: "b", planet: "tatooine" }] })).rejects.toThrow(/task 1 x/);
    await expect(server.gm.chronicle({ ...base, tasks: [{ relic: "relic_destroy_tusken_raider", title: "a", text: "b", target: "Tusken Raider" }] })).rejects.toThrow(/task 1 target/);
    expect(calls).toHaveLength(sent);
  });
});

describe("event intake", () => {
  it("stores every event of the game's file and hands scene events out once across calls", async () => {
    const { server, append } = await boot();
    await server.gm.scene({ player: "kira", scene: "intake", mobile: "commoner" });
    append({ type: "login", player: "tobin", oid: "9", scene: "tatooine" });
    append({ type: "scene", scene: "intake", actor: "501", kind: "heard", who: "Kira", text: "hello" });
    expect(await server.sceneEvents("intake", 0)).toContain('heard who=Kira "hello"');
    append({ type: "scene", scene: "intake", actor: "501", kind: "left", who: "Kira" });
    expect(await server.sceneEvents("intake", 0)).toBe("2026-12-16T12:00:00.000Z scene scene=intake actor=501 left who=Kira");
    expect(await server.sceneEvents("intake", 0)).toMatch(/^\(no events/);
  });
});
