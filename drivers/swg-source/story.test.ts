// nge_story: the story store behind the tool, on disk and in memory, and the
// notes nge_scene and nge_chronicle leave in a story.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply, type FakeContainer } from "../../packages/docker-engine/fake-docker.ts";
import { createStoryStore, storyId } from "../../packages/core/story-store.ts";
import { createServer } from "./server.ts";
import { resolveSettings } from "./tools.ts";

const NOW = Date.parse("2026-12-16T12:00:00Z");
let tick = NOW;

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

async function boot(storyFile?: string, online: string[] = ["kira"]) {
  const engine = await startFakeDocker();
  closers.push(() => engine.close());
  const calls: Array<{ method: string; params: Record<string, string> }> = [];
  let file = Buffer.alloc(0);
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
        calls.push({ method: m[1] ?? "", params });
        if (m[1] === "whois") return { code: 0, stdout: `OK ${params.id} oid=1 online=${online.includes(params.player ?? "") ? 1 : 0}\n` };
        const objects = m[1] === "scene" ? ["501"] : params.action === "start" ? ["700"] : undefined;
        file = Buffer.concat([file, Buffer.from(`${JSON.stringify({ ts: new Date(NOW).toISOString(), type: "result", id: params.id, ok: true, detail: "done", objects })}\n`)]);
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
  const settings = resolveSettings({ serverContainer: "nge", socketPath: engine.socketPath, resultWaitMs: 2000, pollIntervalMs: 5, storyFile });
  const server = createServer(settings, createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5000 }), { now: () => (tick += 100) });
  return { server, calls };
}

const BRIEF = "For: kira, smuggler 34. Here: Mos Eisley, contested. Premise: a farmer is being bled by raiders.";

describe("story store", () => {
  it("keeps stories and notes in a file across reopening", () => {
    const file = join(mkdtempSync(join(tmpdir(), "swg-story-")), "state", "stories.db");
    const a = createStoryStore(file);
    a.open({ id: "the-well-abcd", player: "kira", title: "The Well", brief: BRIEF }, "2026-12-16T12:00:00Z");
    a.note("the-well-abcd", "note", "She spared the raider.", "2026-12-16T12:05:00Z");
    const b = createStoryStore(file);
    expect(b.get("the-well-abcd")).toMatchObject({ player: "kira", status: "open", brief: BRIEF, updated: "2026-12-16T12:05:00Z" });
    expect(b.notes("the-well-abcd", 10)).toEqual([{ ts: "2026-12-16T12:05:00Z", kind: "note", text: "She spared the raider." }]);
    expect(b.list({ status: "open" })[0]).toMatchObject({ id: "the-well-abcd", notes: 1, lastNote: "2026-12-16T12:05:00Z" });
  });

  it("makes ids from titles", () => {
    expect(storyId("The Well at Dusk!", 0)).toBe("the-well-at-dusk-0000");
    expect(storyId("???", 0.5)).toMatch(/^story-[a-z0-9]{4}$/);
  });
});

describe("nge_story", () => {
  it("opens, notes, reads, lists with who is online, rewrites the brief and closes", async () => {
    const { server } = await boot();
    const opened = await server.gm.story({ action: "open", player: "Kira", title: "The Well at Dusk", brief: BRIEF });
    const id = /story (\S+) opened/.exec(opened)?.[1] ?? "";
    expect(id).toMatch(/^the-well-at-dusk-[a-z0-9]{4}$/);
    expect(await server.gm.story({ action: "note", story: id, text: "She spared the last raider." })).toBe(`noted in ${id}`);
    const read = await server.gm.story({ action: "read", story: id });
    expect(read).toContain(BRIEF);
    expect(read).toContain("[note] She spared the last raider.");
    expect(await server.gm.story({ action: "list" })).toMatch(new RegExp(`^${id}  open  kira \\(online now\\)  "The Well at Dusk"  1 note\\(s\\)`));
    await server.gm.story({ action: "brief", story: id, brief: "A new plan." });
    expect(await server.gm.story({ action: "read", story: id })).toContain("A new plan.");
    expect(await server.gm.story({ action: "close", story: id, text: "The farmer is safe; Dravis is named." })).toBe(`story ${id} closed`);
    expect(await server.gm.story({ action: "list" })).toBe("(no open stories)");
    expect(await server.gm.story({ action: "list", status: "all" })).toContain("closed");
    await expect(server.gm.story({ action: "note", story: id, text: "late" })).rejects.toThrow(/is closed/);
  });

  it("refuses bad input and a sixth open story", async () => {
    const { server } = await boot();
    await expect(server.gm.story({ action: "open", player: "kira", title: "x", brief: "" })).rejects.toThrow(/brief/);
    await expect(server.gm.story({ action: "read", story: "nope-0000" })).rejects.toThrow(/no story/);
    await expect(server.gm.story({ action: "note", story: "Bad Id", text: "x" })).rejects.toThrow(/story id/);
    for (let i = 0; i < 5; i++) await server.gm.story({ action: "open", player: "kira", title: `Story ${i}`, brief: BRIEF });
    await expect(server.gm.story({ action: "open", player: "kira", title: "One more", brief: BRIEF })).rejects.toThrow(/already has 5 open stories/);
  });

  it("logs what nge_scene and nge_chronicle create in the story they are given", async () => {
    const { server } = await boot();
    const id = /story (\S+) opened/.exec(await server.gm.story({ action: "open", player: "kira", title: "Raiders", brief: BRIEF }))?.[1] ?? "";
    await server.gm.scene({ player: "kira", scene: "gate", mobile: "tusken_raider", count: 3, story: id });
    await server.gm.chronicle({ player: "kira", action: "create", title: "Raiders at the Gate", text: "They are near.", by: "Vess Tarkin", story: id, tasks: [{ relic: "relic_comm_message_box", title: "A plea", text: "Read it.", message: "Hurry." }] });
    const read = await server.gm.story({ action: "read", story: id });
    expect(read).toMatch(/\[scene\] cast scene gate: 3 x tusken_raider .* objects=501/);
    expect(read).toMatch(/\[chronicle\] chronicle "Raiders at the Gate" by Vess Tarkin for kira, 1 task\(s\): 1\. A plea; .* objects=700/);
    await expect(server.gm.scene({ player: "kira", scene: "gate", mobile: "thug", story: "missing-0000" })).rejects.toThrow(/no story/);
  });

  it("survives a server restart when a file is configured", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "swg-story-")), "stories.db");
    const first = await boot(file);
    const id = /story (\S+) opened/.exec(await first.server.gm.story({ action: "open", player: "kira", title: "Long game", brief: BRIEF }))?.[1] ?? "";
    await first.server.gm.story({ action: "note", story: id, text: "Day one." });
    const second = await boot(file, []);
    expect(await second.server.gm.story({ action: "list" })).toContain(`${id}  open  kira (offline)`);
    expect(await second.server.gm.story({ action: "read", story: id })).toContain("[note] Day one.");
  });
});
