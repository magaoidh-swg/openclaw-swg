// The scene verbs (nge_scene, nge_actor, nge_narrate) and the scene event queue
// (nge_scene_events) against a fake Docker engine that answers like script.gm.gm_bridge.
import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply, type FakeContainer } from "../../packages/docker-engine/fake-docker.ts";
import { createServer } from "./server.ts";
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
      if (cmd[0] === "sh" && cmd[2]?.includes("ServerConsole")) {
        const m = /^game any runScript gm\.gm_bridge (\w+) (.*)$/.exec(cmd[5] ?? "");
        if (!m) return { code: 0, stdout: "" };
        const params = Object.fromEntries(new URLSearchParams((m[2] ?? "").replace(/\+/g, "%2B")));
        const call = { method: m[1] ?? "", params };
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

describe("nge_scene", () => {
  it("spawns holding actors and journals them so undo removes them", async () => {
    const { server, calls } = await boot();
    const text = await server.gm.scene({ player: "Kira", scene: "alley-ambush", mobile: "thug", count: 2, name: "Dune Cutter" });
    expect(calls[0]).toMatchObject({ method: "scene", params: { player: "kira", scene: "alley-ambush", mobile: "thug", count: "2", radius: "6", minutes: "30", hold: "1", name: "Dune Cutter" } });
    expect(text).toContain("objects=501,502");
    expect(text).toContain("undo with nge_undo");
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

describe("nge_actor", () => {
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

describe("nge_narrate", () => {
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

describe("nge_scene_events", () => {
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

describe("nge_scene balance", () => {
  it("leaves level to the game (the character's own) and passes toughness", async () => {
    const { server, calls } = await boot();
    const text = await server.gm.scene({ player: "kira", scene: "duel", mobile: "bounty_hunter", toughness: "elite" });
    expect(calls[0]?.params.level).toBeUndefined();
    expect(calls[0]?.params.toughness).toBe("elite");
    expect(text).toContain("at the character's level elite");
    await expect(server.gm.scene({ player: "kira", scene: "duel", mobile: "bounty_hunter", toughness: "godlike" })).rejects.toThrow(/toughness must be one of/);
  });
});

describe("nge_actor on an actor that is gone", () => {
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
