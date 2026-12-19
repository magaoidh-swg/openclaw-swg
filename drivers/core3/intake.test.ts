// The Core3 server's staff tells and mail, answered inside (issue #240, part 3): a made-up Core3
// server plays the REST inbox and the reply endpoint (an HTTP server here) and the console behind
// the fake Docker engine (fake-core3.ts); the test plays the Studio's runner through the turn desk.
import { OFFICIAL } from "../../packages/core/ruleset.ts";
import { CUSTOM_BASE } from "../../packages/core/ruleset.fixture.ts";
import { tellRules, type TellRules } from "../../packages/core/route.ts";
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
import { CORE3_EVENT_KINDS } from "./events.ts";
import { CORE3_INBOX_KEY, createCore3Intake } from "./intake.ts";
import { BOOK, MODES, roleOptions } from "./roles.ts";
import { createServer, manualClock, type SwgSettings } from "./server.ts";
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

async function boot(o: { answers?: boolean; level?: number; events?: string[]; eventsPerDay?: number; rules?: () => Promise<TellRules | undefined> } = {}) {
  const rest = await restInbox();
  const game = madeUpCore3();
  game.online.set("Ann", { zone: "tatooine", x: 100, y: 200, cash: 500, items: [] });
  game.online.set("Bob", { zone: "naboo", x: 0, y: 0, cash: 0, items: [] });
  game.mobiles.add("rancor");
  const engine = await startFakeDocker(CORE3_FAKE_DOCKER);
  closers.push(() => engine.close());
  // the online file: Ann is an admin of level 2, Bob a player
  const whoJson = JSON.stringify({ countPlayers: 2, clients: [{ firstName: "Ann", accountID: 1, admin_level: 2, zone: "tatooine" }, { firstName: "Bob", accountID: 2, admin_level: 0, zone: "naboo" }] });
  engine.set("game", game.container({ whoJson }));
  engine.set("game-db", game.container());
  const settings: SwgSettings = {
    ...resolveSettings({ ...TEST_CONFIG, tellIntake: "on", agentChatName: "Holo", chatUrl: rest.url }),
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
  const holo = checkName({ name: "Holo", mode: "staff", access: "staff", level: o.level ?? 1, greeting: "", events: o.events ?? [], ...(o.eventsPerDay !== undefined ? { limits: { eventsPerDay: o.eventsPerDay } } : {}) }, { modes: MODES.map((r) => r.name), ownerOnly: ["developer"], inside: insideModes(BOOK), staffOnly: ["staff"], eventKinds: CORE3_EVENT_KINDS.map((k) => k.kind) });
  // answers: false is only ever a row kept from before every name was answered here (#229): a save always answers
  await s.saveTellName(o.answers === false ? { ...holo, answers: false } : holo, "operator", "T");
  const server = createServer(settings, docker);
  const logged: string[] = [];
  const intake = createCore3Intake({ settings, store, chat, turns: desk, adminLevel: (name, signal) => server.adminLevel(name, signal), now: () => NOW, waitSeconds: 0, log: (m) => logged.push(m), ...(o.rules ? { rules: o.rules } : {}) });
  /** The runner: claim the next turn, and make a call with its token as a model would. */
  const claim = async () => {
    const t = await desk.claim();
    if (!t) return undefined;
    const opened = await desk.open(t.token);
    if (!opened || "refused" in opened) throw new Error("the turn's token opened nothing");
    const call = (tool: string, args: Record<string, unknown>) => runTool(opened.options, tool, args, { id: `${t.n}-${tool}`, client: "runner", asker: opened.asker, turn: opened.turn, ...(opened.agent ? { agent: opened.agent } : {}) });
    return { t, opened, call };
  };
  return { rest, game, settings, store, desk, intake, claim, agents, chat, server, logged };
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

  it("under Official the Game master, this game's only agent in game and one that does nothing but requests, answers nobody: a staff member is refused and told why, and an event starts nothing (#324)", async () => {
    const official = async () => tellRules({ ruleset: "official", switches: OFFICIAL }, ["staff"]);
    const { rest, intake, store, game } = await boot({ rules: official, events: ["death"] });
    rest.say("Ann", "Spawn two rancors around me", 2);
    rest.say("Server", "event death: Ann was killed by a krayt dragon at Tatooine (10, 20)", 0);
    expect(await intake.round()).toBe(1);
    expect((await (await store()).tells({ limit: 10 }))[0]).toMatchObject({ from: "ann", decision: "refused", reason: "ruleset" });
    expect(rest.replies).toEqual([{ to: "Ann", body: "Holo is not available on this server: its rules let nobody ask for things for themselves." }]);
    expect(await (await store()).turns({ limit: 10 })).toEqual([]);
    expect(game.console).toEqual([]);
    // as before (Custom, upgraded), the same tell is a turn
    const before = await boot({ rules: async () => tellRules({ ruleset: "custom", switches: CUSTOM_BASE }, ["staff"]) });
    before.rest.say("Ann", "Spawn two rancors around me", 2);
    await before.intake.round();
    expect((await (await before.store()).turns({ limit: 10 })).map((t) => t.mode)).toEqual(["staff"]);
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

  it("a name kept from before every name was answered here (#229) records the tell, says nothing, and starts nothing, events neither", async () => {
    const { rest, intake, store } = await boot({ answers: false, events: ["death"] });
    rest.say("Ann", "hello", 2);
    rest.say("Server", "event death: Ann was killed by a krayt dragon at Tatooine (10, 20)", 0);
    expect(await intake.round()).toBe(1);
    expect(await (await store()).turns({ limit: 10 })).toEqual([]);
    expect(rest.replies).toEqual([]);
    expect((await (await store()).tells({ limit: 10 }))[0]).toMatchObject({ decision: "refused", reason: "waiting" });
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

describe("the Core3 server's events start turns (issue #264)", () => {
  const ALL = ["login", "death", "badge", "ticket"];
  const turnsOf = async (store: () => ReturnType<typeof sharedStore>) => (await (await store()).turns({ limit: 20 })).map((t) => ({ kind: t.kind, name: t.name, player: t.player, about: t.about, quiet: t.quiet, source: t.source }));

  it("a death and a badge of a character the name takes a tell from each start one quiet turn, once, also after a restart", async () => {
    const { rest, intake, store, settings, chat, desk, claim } = await boot({ events: ALL });
    rest.say("Server", "event death: Ann was killed by a rancor at Mos Eisley (tatooine)");
    rest.say("Server", "event badge: Ann earned badge 12 at Mos Eisley (tatooine)");
    await intake.round();
    const turns = await turnsOf(store);
    expect(turns).toHaveLength(2);
    expect(turns.every((t) => t.kind === "game" && t.name === "Holo" && t.player === "ann" && t.quiet)).toBe(true);
    expect(turns.map((t) => t.about).sort()).toEqual(["event badge", "event death"]);
    // the turn is told what happened, that it is not a tell, and that its answer is not sent
    const first = await claim();
    expect(first?.t.text).toMatch(/^\(event (death|badge)\) This is not a tell\. The game reports that Ann /);
    expect(first?.t.text).toContain("is not shown to the player");
    expect(first?.opened.asker).toBe("ann");
    // the inbox read again, and by a new intake after a restart of the service: nothing new
    await intake.round();
    await createCore3Intake({ settings, store, chat, turns: desk, now: () => NOW, waitSeconds: 0 }).round();
    expect(await turnsOf(store)).toHaveLength(2);
  });

  it("starts nothing for a kind the name did not choose, a character it would not take a tell from, a landing or the game master's turn", async () => {
    const { rest, intake, store, logged } = await boot({ events: ["death"] });
    rest.say("Server", "event badge: Ann earned badge 12 at Mos Eisley (tatooine)");
    // Bob is not an admin, and the name is for the game's admins: the staff mode would act for him
    rest.say("Server", "event death: Bob was killed by a rancor at Theed (naboo)");
    rest.say("Server", "event landing: a imperial city landing is starting at Bestine (tatooine)");
    rest.say("Server", "event dm_turn: 2 online (Ann, Bob). Your turn as game master: you may run something small for them, or do nothing.");
    await intake.round();
    expect(await turnsOf(store)).toEqual([]);
    expect(logged.join("\n")).toContain("event death of Bob started no turn of Holo: Holo answers the game's admins only, and Bob is not one");
  });

  it("a login starts a turn only with something open: a help ticket, then not again for twelve hours", async () => {
    const { rest, intake, store } = await boot({ events: ALL });
    rest.say("Server", "event login: Ann logged in at Mos Eisley (tatooine). Online: Ann, Bob");
    await intake.round();
    expect(await turnsOf(store)).toEqual([]);
    rest.say("Server", "event ticket: Ann filed a help ticket: my speeder is gone");
    rest.say("Server", "event login: Ann logged in at Mos Eisley (tatooine). Online: Ann");
    await intake.round();
    const turns = await (await store()).turns({ limit: 10 });
    expect(turns.map((t) => t.about).sort()).toEqual(["event login", "event ticket"]);
    const login = turns.find((t) => t.about === "event login");
    expect(login?.text).toContain('has something open with you: the help ticket they filed');
    expect(login?.text).toContain("my speeder is gone");
    rest.say("Server", "event login: Ann logged in at Mos Eisley (tatooine). Online: Ann");
    await intake.round();
    expect(await turnsOf(store)).toHaveLength(2);
  });

  it("nothing starts while the staff agent is off, or past the name's events for the day", async () => {
    const off = await boot({ events: ALL });
    const staff = (await off.agents.list()).find((a) => a.role === "staff")!;
    await off.agents.setOn(staff.id, false, "operator");
    off.rest.say("Server", "event death: Ann was killed by a rancor at Mos Eisley (tatooine)");
    await off.intake.round();
    expect(await turnsOf(off.store)).toEqual([]);
    const one = await boot({ events: ALL, eventsPerDay: 1 });
    one.rest.say("Server", "event death: Ann was killed by a rancor at Mos Eisley (tatooine)");
    one.rest.say("Server", "event badge: Ann earned badge 3 at Mos Eisley (tatooine)");
    await one.intake.round();
    expect(await turnsOf(one.store)).toHaveLength(1);
  });

  it("a name chooses only the kinds the driver offers", () => {
    const rules = { modes: MODES.map((r) => r.name), ownerOnly: ["developer"], inside: insideModes(BOOK), staffOnly: ["staff"], eventKinds: CORE3_EVENT_KINDS.map((k) => k.kind) };
    expect(() => checkName({ name: "Holo", mode: "staff", access: "staff", answers: true, events: ["landing"] }, rules)).toThrow(/"landing" is not one of the game's events a turn can start from: login, death, badge, ticket/);
    // a form that still sends answers: false saves a name that is answered, with its events (#229)
    expect(checkName({ name: "Holo", mode: "staff", access: "staff", answers: false, events: ["death"] }, rules)).toMatchObject({ answers: true, events: ["death"] });
    expect(() => checkName({ name: "Holo", mode: "staff", access: "staff", answers: true, events: ["death"] }, { ...rules, eventKinds: [] })).toThrow(/do not choose the game's events/);
  });
});
