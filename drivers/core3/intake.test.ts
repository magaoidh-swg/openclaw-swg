// The Core3 server's staff tells and mail, answered inside (issue #240, part 3): a made-up Core3
// server plays the REST inbox and the reply endpoint (an HTTP server here) and the console behind
// the fake Docker engine (fake-core3.ts); the test plays the Studio's runner through the turn desk.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createAgents } from "../../packages/core/agents.ts";
import { createTurnDesk } from "../../packages/core/desk.ts";
import { guideTool } from "../../packages/core/guides.ts";
import { runTool, type McpOptions } from "../../packages/core/mcp.ts";
import { withModeApprovals } from "../../packages/core/mode-approvals.ts";
import { insideModes } from "../../packages/core/roles.ts";
import { checkName } from "../../packages/core/route.ts";
import { sharedStore } from "../../packages/core/store.ts";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { startFakeDocker } from "../../packages/docker-engine/fake-docker.ts";
import { createChatClient, chunkReply, type ChatMessage } from "./chat.ts";
import { madeUpCore3 } from "./fake-core3.ts";
import { GUIDES } from "./guides.generated.ts";
import { CORE3_INBOX_KEY, createCore3Intake } from "./intake.ts";
import { BOOK, MODES, roleOptions } from "./roles.ts";
import { manualClock, type SwgSettings } from "./server.ts";
import { CORE3_FAKE_DOCKER, TEST_CONFIG } from "./test-config.ts";
import { createTools, resolveSettings, withDocs } from "./tools.ts";

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

const NOW = Date.parse("2026-12-11T12:00:00.000Z");
const KEY = "rest-key-0123456789";

/** The game's REST inbox and reply endpoint, as the fork serves them; every name made up. */
async function restInbox() {
  const queue: ChatMessage[] = [];
  const replies: Array<{ to: string; body: string }> = [];
  let lastId = 0;
  const offline = new Set<string>();
  const afters: number[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://game");
    const send = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { status: "ERROR", error_message: "unauthorized" });
    if (req.method === "GET" && url.pathname === "/v1/chat/agent/inbox/") {
      const after = Number(url.searchParams.get("after") ?? 0);
      afters.push(after);
      // An `after` the server never issued counts as 0.
      const from = after > lastId ? 0 : after;
      const messages = queue.filter((m) => m.id > from).map((m) => ({ id: m.id, from: m.from, oid: 1, account: 1, admin_level: m.adminLevel ?? 0, text: m.text, time: m.time, ...(m.kind ? { kind: m.kind, subject: m.subject } : {}) }));
      return send(200, { status: "OK", agent: "Holo", last_id: lastId, messages });
    }
    if (req.method === "POST" && url.pathname === "/v1/chat/agent/reply/") {
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString("utf8")));
      req.on("end", () => {
        const b = JSON.parse(raw) as { to: string; body: string };
        if (offline.has(b.to.toLowerCase())) return send(200, { status: "OK", delivered: false, reason: "offline" });
        replies.push(b);
        send(200, { status: "OK", delivered: true, parts: 1 });
      });
      return;
    }
    send(404, { status: "ERROR", error_message: "no such endpoint" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  closers.push(() => new Promise((r) => server.close(() => r())));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    replies,
    offline,
    afters,
    /** A tell or a mail reaches the agent's name. */
    say(from: string, text: string, adminLevel = 0, mail?: { subject: string }) {
      lastId += 1;
      queue.push({ id: lastId, from, adminLevel, text: mail ? `mail from ${from}: ${mail.subject}\n${text}` : text, time: Math.floor(NOW / 1000), ...(mail ? { kind: "mail", subject: mail.subject } : {}) });
    },
    /** The game starts again: its inbox is empty and numbers from 1. */
    restart() {
      queue.length = 0;
      lastId = 0;
    },
  };
}

async function boot(o: { answers?: boolean; level?: number } = {}) {
  const rest = await restInbox();
  const game = madeUpCore3();
  game.online.set("Ann", { zone: "tatooine", x: 100, y: 200, cash: 500, items: [] });
  game.online.set("Bob", { zone: "naboo", x: 0, y: 0, cash: 0, items: [] });
  game.mobiles.add("rancor");
  const engine = await startFakeDocker(CORE3_FAKE_DOCKER);
  closers.push(() => engine.close());
  engine.set("game", game.container());
  engine.set("game-db", game.container());
  const settings: SwgSettings = {
    ...resolveSettings({ ...TEST_CONFIG, tellIntake: "record", agentChatName: "Holo", chatUrl: rest.url }),
    socketPath: engine.socketPath,
    requestTimeoutMs: 5_000,
    luaWaitMs: 50,
    pollIntervalMs: 10,
  };
  const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: settings.requestTimeoutMs });
  const plain: McpOptions = { name: "core3", version: "test", instructions: "", role: "developer", tools: [...createTools(settings, docker, manualClock("2026-12-11T00:00:00.000Z")), withDocs(guideTool("guide", GUIDES))] };
  const { options, whenDecided } = withModeApprovals(BOOK, plain, settings);
  const store = () => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);
  const agents = createAgents({ store, role: (n) => MODES.some((r) => r.name === n) });
  await agents.define();
  const chat = createChatClient({ baseUrl: rest.url, token: KEY });
  const desk = createTurnDesk({
    store,
    agentOf: (mode) => agents.ofMode(mode),
    view: (mode) => (insideModes(BOOK).includes(mode) ? roleOptions(options, MODES.find((r) => r.name === mode)!) : undefined),
    prompt: (mode) => MODES.find((r) => r.name === mode)?.prompt ?? "",
    sendTell: (_from, to, text) => chat.reply({ to, text }),
    // the working notices are not this test's
    notices: { ackAfterMs: 0, stillWorkingMs: 0 },
    now: () => NOW,
  });
  whenDecided((a) => desk.decided(a));
  // The name staff tell in game, bound to the staff mode, for the game's admins of level 1 and up, answered here.
  const s = await store();
  await s.saveTellName(checkName({ name: "Holo", mode: "staff", access: "staff", level: o.level ?? 1, answers: o.answers ?? true, greeting: "" }, { modes: MODES.map((r) => r.name), ownerOnly: ["developer"], inside: insideModes(BOOK), staffOnly: ["staff"] }), "operator", "T");
  const intake = createCore3Intake({ settings, store, chat, turns: desk, now: () => NOW, waitSeconds: 0 });
  /** The runner: claim the next turn, and make a call with its token as a model would. */
  const claim = async () => {
    const t = await desk.claim();
    if (!t) return undefined;
    const opened = await desk.open(t.token);
    if (!opened || "refused" in opened) throw new Error("the turn's token opened nothing");
    const call = (tool: string, args: Record<string, unknown>) => runTool(opened.options, tool, args, { id: `${t.n}-${tool}`, client: "runner", asker: opened.asker, turn: opened.turn, ...(opened.agent ? { agent: opened.agent } : {}) });
    return { t, opened, call };
  };
  return { rest, game, settings, store, desk, intake, claim, agents };
}

describe("the Core3 inbox, read by this service", () => {
  it("a staff member's tell becomes a turn of the staff mode, acts on them only, and its answer is sent through the reply endpoint", async () => {
    const { rest, game, intake, claim, desk, store } = await boot();
    rest.say("Ann", "Spawn two rancors around me", 2);
    expect(await intake.round()).toBe(1);
    const turn = await claim();
    expect(turn?.t).toMatchObject({ name: "Holo", mode: "staff", player: "ann", text: "Spawn two rancors around me" });
    expect(turn!.opened.options.tools.map((t) => t.name)).not.toContain("eval");
    // for someone else: refused by the service, and the game is not asked
    expect((await turn!.call("grant", { kind: "credits", player: "Bob", amount: 100 })).text).toMatch(/acts on ann only/);
    expect(game.console).toEqual([]);
    // for the asker: done
    expect((await turn!.call("spawn", { action: "place", player: "Ann", template: "rancor", count: 2 })).text).toMatch(/^2 rancor spawned around Ann/);
    await desk.report(turn!.t.n, { state: "done", reply: "Two rancors are around you." });
    expect(rest.replies).toEqual([{ to: "ann", body: "Two rancors are around you." }]);
    expect((await desk.get(turn!.t.n))?.state).toBe("done");
    // the tell is kept, routed to the name, once
    const tells = await (await store()).tells({ limit: 10 });
    expect(tells.map((t) => [t.from, t.name, t.decision])).toEqual([["ann", "Holo", "routed"]]);
  });

  it("a mail is taken in whole; the game's own events are passed over; nothing is read twice", async () => {
    const { rest, intake, store } = await boot();
    rest.say("Server", "event login: Ann logged in at Mos Eisley");
    rest.say("Ann", "1. a rancor\n2. a waypoint", 2, { subject: "two things" });
    expect(await intake.round()).toBe(1);
    expect(await intake.round()).toBe(0);
    const tells = await (await store()).tells({ limit: 10 });
    expect(tells.map((t) => t.text)).toEqual(["mail from Ann: two things\n1. a rancor\n2. a waypoint"]);
    expect(await (await store()).kvGet(CORE3_INBOX_KEY)).toBe("2");
    expect(rest.afters.at(-1)).toBe(2);
  });

  it("someone below the name's admin level is refused, and told why once", async () => {
    const { rest, intake, store } = await boot({ level: 5 });
    rest.say("Bob", "give me credits", 1);
    rest.say("Bob", "please", 1);
    expect(await intake.round()).toBe(2);
    expect((await (await store()).tells({ limit: 10 })).map((t) => t.decision)).toEqual(["refused", "refused"]);
    expect(rest.replies).toHaveLength(1);
    expect(rest.replies[0]!.to).toBe("Bob");
    expect(await (await store()).turns({ limit: 10 })).toEqual([]);
  });

  it("a name not answered here records the tell and starts nothing", async () => {
    const { rest, intake, store } = await boot({ answers: false });
    rest.say("Ann", "hello", 2);
    expect(await intake.round()).toBe(1);
    expect(await (await store()).turns({ limit: 10 })).toEqual([]);
    expect(rest.replies).toEqual([]);
  });

  it("the staff agent switched off: nothing runs, and the asker is told", async () => {
    const { rest, intake, agents, store } = await boot();
    const staff = (await agents.list()).find((a) => a.role === "staff")!;
    await agents.setOn(staff.id, false, "operator");
    rest.say("Ann", "revive me", 2);
    expect(await intake.round()).toBe(1);
    expect(await (await store()).turns({ limit: 10 })).toEqual([]);
    expect(rest.replies[0]?.to).toBe("Ann");
  });

  it("after the game starts again it reads from the start of the new inbox", async () => {
    const { rest, intake, store } = await boot({ answers: false });
    rest.say("Ann", "one", 2);
    rest.say("Ann", "two", 2);
    await intake.round();
    rest.restart();
    rest.say("Ann", "three", 2);
    expect(await intake.round()).toBe(1);
    expect((await (await store()).tells({ limit: 10 })).map((t) => t.text).sort()).toEqual(["one", "three", "two"]);
    expect(await (await store()).kvGet(CORE3_INBOX_KEY)).toBe("1");
  });

  it("an answer for someone who went offline is kept as not delivered", async () => {
    const { rest, intake, claim, desk } = await boot();
    rest.say("Ann", "where am I", 2);
    await intake.round();
    const turn = await claim();
    rest.offline.add("ann");
    await desk.report(turn!.t.n, { state: "done", reply: "On Tatooine." });
    expect((await desk.get(turn!.t.n))?.state).toBe("undelivered");
  });

  it("a gift over the cap waits for a person, and the decision wakes the asker's lane", async () => {
    const { rest, intake, claim, desk, store } = await boot();
    rest.say("Ann", "give me 50000 credits", 2);
    await intake.round();
    const turn = await claim();
    const r = await turn!.call("grant", { kind: "credits", player: "Ann", amount: 50_000 });
    expect(r.text).toMatch(/waiting for approval (\d+)/);
    await desk.report(turn!.t.n, { state: "done", reply: "A person is being asked." });
    const s = await store();
    const id = Number(/waiting for approval (\d+)/.exec(r.text)![1]);
    expect((await s.getApproval(id))?.turn).toBe(turn!.t.n);
  });
});

describe("chunkReply", () => {
  it("cuts a long answer at spaces into bodies the reply endpoint takes", () => {
    const parts = chunkReply(`${"word ".repeat(700)}end`);
    expect(parts.length).toBe(3);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(1500);
  });
});
