// The Core3 staff mode and the approvals of the Core3 driver (issue #240), against a made-up Core3
// server (fake-core3.ts) behind the fake Docker engine. Calls go through runTool as an agent's
// would: in a turn of the runner (the asker set by the service), from outside one, and as a person.
import { CUSTOM_BASE } from "../../packages/core/ruleset.fixture.ts";
import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { createTurnDesk } from "../../packages/core/desk.ts";
import { startFakeDocker } from "../../packages/docker-engine/fake-docker.ts";
import { offeredNow, runTool, type McpOptions } from "../../packages/core/mcp.ts";
import { withModeApprovals } from "../../packages/core/mode-approvals.ts";
import { policyNow, roleContext, saveMode } from "../../packages/core/modes.ts";
import { saveRuleset } from "../../packages/core/ruleset-now.ts";
import { classGaps, insideModes, limitProblems, limitsText } from "../../packages/core/roles.ts";
import { groupOf, mustStay, switchedOffRefusal } from "../../packages/core/agent-tools.ts";
import { narrowed } from "../../packages/core/agent-tools-now.ts";
import { sharedStore } from "../../packages/core/store.ts";
import { laneOf, limitsOf } from "../../packages/core/turns.ts";
import { madeUpCore3, type MadeUpCore3 } from "./fake-core3.ts";
import { UNASKED } from "./held.ts";
import { BOOK, changesSomething, CLASSES, DEVELOPER, MODES, PARAMETERS, roleOptions, STAFF } from "./roles.ts";
import { manualClock, type SwgSettings } from "./server.ts";
import { ring, staffEvent } from "./staff.ts";
import { CORE3_FAKE_DOCKER, TEST_CONFIG } from "./test-config.ts";
import { createTools, resolveSettings, withDocs } from "./tools.ts";
import { guideTool } from "../../packages/core/guides.ts";
import { GUIDES } from "./guides.generated.ts";

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

async function boot(prepare: (g: MadeUpCore3) => void = () => undefined, more: Record<string, unknown> = {}) {
  const game = madeUpCore3();
  game.online.set("Ann", { zone: "tatooine", x: 100, y: 200, cash: 500, items: [] });
  game.online.set("Bob", { zone: "naboo", x: 0, y: 0, cash: 0, items: [] });
  game.scripts.add("object/tangible/food/crafted/dessert_bofa_treat.lua");
  game.mobiles.add("rancor");
  prepare(game);
  const engine = await startFakeDocker(CORE3_FAKE_DOCKER);
  closers.push(() => engine.close());
  engine.set("game", game.container());
  engine.set("game-db", game.container());
  // A settings object of its own: the store is kept in memory under it, one for each test.
  const settings: SwgSettings = { ...resolveSettings({ ...TEST_CONFIG, protectedCharacters: ["Owner"], ruleset: "custom", rules: CUSTOM_BASE, ...more }), socketPath: engine.socketPath, requestTimeoutMs: 5_000, luaWaitMs: 50, pollIntervalMs: 10 };
  const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: settings.requestTimeoutMs });
  const plain: McpOptions = { name: "core3", version: "test", instructions: "", role: "developer", tools: [...createTools(settings, docker, manualClock("2026-12-11T00:00:00.000Z")), withDocs(guideTool("guide", GUIDES))] };
  // the roles' context as main.ts gives it: the test list and the ruleset as they stand, and who is on the team (the
  // admin level the game reports; this game takes tells from its staff only, so every one who asks is, unless a test says)
  const admins = (more.admins as string[] | undefined) ?? ["ann", "bob", "owner"];
  const context = { ...roleContext(settings), team: async (player: string) => admins.includes(player) };
  const { options, approvals } = withModeApprovals(BOOK, plain, settings, { context });
  const staff = roleOptions(options, STAFF, context);
  const store = () => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);
  const now = "2026-12-11T00:00:00.000Z";
  await (await store()).saveTellName({ name: "Holo", mode: "staff", access: "staff", characters: [], on: true, greeting: "", answers: true, limits: limitsOf(undefined) }, "operator", now);
  const desk = createTurnDesk({
    store,
    agentOf: async () => ({ id: "staff", name: "Game Master", role: "staff" }),
    view: () => staff,
    prompt: () => "",
    sendTell: async () => undefined,
    notices: { ackAfterMs: 0, stillWorkingMs: 0 },
    now: () => Date.parse(now),
  });
  /** A call in a turn of the runner that `asker` started: the service says who asked, never the model. */
  const inTurn = async (asker: string, tool: string, args: Record<string, unknown>) => {
    await (await store()).queueTurn({ kind: "tell", name: "Holo", mode: "staff", player: asker, lane: laneOf("Holo", asker), text: "asked", asked: true }, now);
    const t = await desk.claim();
    const opened = t && await desk.open(t.token);
    if (!opened || "refused" in opened) throw new Error("the turn's token opened nothing");
    const { options, ...by } = opened;
    const result = await runTool(options, tool, args, { ...by, id: `t${opened.turn}`, client: "runner" });
    await desk.report(opened.turn, { state: "done" });
    return result;
  };
  return { game, settings, options, staff, approvals, store, inTurn };
}

describe("the Core3 modes", () => {
  it("the staff mode holds typed tools only: no code, no console, no database, and only it is answered inside", () => {
    expect(STAFF.tools).toEqual(["guide", "approval", "status", "find", "read", "journal", "inspect", "player", "grant", "spawn"]);
    for (const code of ["eval", "lua", "console", "sql", "script", "override", "restart", "backup", "save", "tell", "undo", "logs", "online"]) expect(STAFF.tools).not.toContain(code);
    expect(insideModes(BOOK)).toEqual(["staff"]);
    expect(DEVELOPER.inside).toBeUndefined();
    expect(STAFF.forStaff).toBe(true);
    // the developer asks a person by default: before approvals these calls needed the owner's yes as an argument
    expect(DEVELOPER.policy).toBe("risky");
  });

  it("says of every limit of every role whether it is a refusal or a bound (#468)", () => {
    expect(limitProblems(MODES)).toEqual([]);
    const kinds = Object.fromEntries(STAFF.limits.map((l) => [l.text, l.kind]));
    expect(kinds["A player is never killed, frozen or stripped of anything."]).toBe("refusal");
    expect(kinds["It reads the server's scripts and documents, not its configuration."]).toBe("bound");
    // an agent is told every one, in the role's order
    expect(limitsText(STAFF).startsWith("It changes only the character of the member of the team who asked in game, whatever the Rules say of another player.")).toBe(true);
  });

  it("a tool switched off for the Game Master (#427) is held by the same code as on SWG Source: off its list, refused in a turn, and every tool has a heading", async () => {
    const { staff, store, inTurn, game } = await boot();
    expect(narrowed(BOOK).map((r) => r.name)).toEqual(["staff"]);
    for (const tool of STAFF.tools as readonly string[]) expect(groupOf(BOOK, tool), tool).not.toBe("other");
    expect(Object.fromEntries(["inspect", "grant", "player", "spawn"].map((t) => [t, groupOf(BOOK, t)]))).toEqual({ inspect: "reads", grant: "gifts", player: "characters", spawn: "world" });
    expect(mustStay(STAFF)).toEqual({});
    const mine = (...gone: string[]) => (STAFF.tools as readonly string[]).filter((t) => !gone.includes(t)).sort();
    expect((await offeredNow(staff)).tools.map((t) => t.name).sort()).toEqual(mine());
    await (await store()).setSetting("agent.tools.off.staff", JSON.stringify(["grant", "console"]), "operator", "2026-12-11T00:00:00.000Z");
    const told = await offeredNow(staff);
    expect(told.tools.map((t) => t.name).sort()).toEqual(mine("grant"));
    expect(told.instructions).not.toMatch(/Your tools are [^.]*\bgrant\b/);
    const refused = await inTurn("Ann", "grant", { player: "Ann", kind: "credits", count: 100 });
    expect(refused.text).toBe(`error: ${switchedOffRefusal("grant")}`);
    expect(game.online.get("Ann")?.cash).toBe(500);
    expect(await (await store()).approvals({})).toEqual([]);
    // what is on is as it was
    expect((await inTurn("Ann", "inspect", { player: "Ann" })).isError).toBe(false);
    // switched back on, it gives again
    await (await store()).setSetting("agent.tools.off.staff", undefined, "operator", "2026-12-11T00:01:00.000Z");
    expect((await inTurn("Ann", "grant", { player: "Ann", kind: "credits", count: 100 })).text).not.toMatch(/switched off/);
  });

  it("reads are known, and anything else is a change", () => {
    expect(changesSomething("inspect", { player: "Ann" })).toBe(false);
    expect(changesSomething("spawn", { action: "list" })).toBe(false);
    expect(changesSomething("spawn", { action: "place" })).toBe(true);
    expect(changesSomething("eval", { mode: "read" })).toBe(false);
    expect(changesSomething("eval", {})).toBe(true);
    expect(changesSomething("sql", { query: "select 1" })).toBe(false);
    expect(changesSomething("sql", { query: "delete", write: true })).toBe(true);
    expect(changesSomething("a_new_tool", {})).toBe(true);
  });

  it("a turn's tools are the staff mode's, and the staff mode cannot be set to ask nobody", async () => {
    const { staff, settings } = await boot();
    expect(staff.tools.map((t) => t.name).sort()).toEqual([...STAFF.tools].sort());
    await expect(saveMode(BOOK, settings, "staff", { policy: "none" }, "operator", "T")).rejects.toThrow(/cannot ask nobody/);
  });
});

describe("the staff mode in a turn", () => {
  it("gives the one who asked credits, records the gift, and sends the module's own call", async () => {
    const { game, inTurn, store } = await boot();
    const r = await inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 500 });
    expect(r.isError).toBe(false);
    expect(r.text).toBe("Ann is given 500 credits (cash; they had 500).");
    expect(game.online.get("Ann")!.cash).toBe(1000);
    expect(game.snippets).toContain('return GameMaster:_give({player = "Ann", credits = 500})');
    expect(await (await store()).giftSum({ player: "Ann", since: "2000-01-01T00:00:00.000Z" })).toBe(500);
    expect(game.journal.some((l) => l.includes('"kind":"act"') && l.includes("grant 500 credits to Ann"))).toBe(true);
  });

  it("refuses a change for anyone but the asker, and anything from outside a turn, before the game is asked", async () => {
    const { game, staff, inTurn } = await boot();
    const other = await inTurn("ann", "grant", { kind: "credits", player: "Bob", amount: 100 });
    expect(other.text).toBe("error: this turn was started by ann, and the staff role acts on ann only: grant for bob is refused, whatever the Rules say of another player, and not kept for approval");
    const outside = await runTool(staff, "spawn", { action: "place", player: "Ann", template: "rancor" }, { id: "x", client: "someone" });
    expect(outside.text).toMatch(/acts only for the member of the team who asked in game/);
    const nobody = await inTurn("ann", "player", { action: "revive" });
    expect(nobody.isError).toBe(true);
    expect(game.console).toEqual([]);
    // reading anyone is allowed
    expect((await inTurn("ann", "inspect", { player: "Bob" })).text).toMatch(/^Bob: naboo at x=0 y=0 \(outdoors\)/);
    // a turn nobody's tell started (the game's, a decision on one of them) makes no request for its character (#510)
    const unasked = await runTool(staff, "grant", { kind: "credits", player: "Ann", amount: 100 }, { id: "g", client: "runner", asker: "ann", turn: 999 });
    expect(unasked.text).toMatch(/acts only for the member of the team who asked in game, in a turn their tell started/);
    expect(unasked.isError).toBe(true);
  });

  it("gives every tool and every variant of what it does of the Game Master a class (#510): every change it makes is a request", () => {
    const tools = createTools(resolveSettings(TEST_CONFIG), createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 }));
    const names = STAFF.tools as readonly string[];
    const { missing, wrong } = classGaps(BOOK, tools, names, PARAMETERS);
    expect(missing).toEqual([]);
    expect(wrong).toEqual([]);
    for (const name of names) {
      const spec = CLASSES[name];
      const kinds = typeof spec === "object" ? Object.values(spec.values) : [spec];
      for (const kind of kinds) expect(["read", "request"], name).toContain(kind);
    }
    expect((CLASSES.grant as { arg: string }).arg).toBe("kind");
    // a new kind of grant, with no class, fails
    const grown = tools.map((t) => (t.name === "grant" ? { ...t, parameters: { ...t.parameters, properties: { ...(t.parameters as { properties: Record<string, { enum?: string[] }> }).properties, kind: { type: "string", enum: ["credits", "item", "skill"] } } } } : t));
    expect(classGaps(BOOK, grown, names, PARAMETERS).missing).toEqual(["grant kind=skill: no class"]);
  });

  it("parks credits over the cap for a person, and runs them once approved", async () => {
    const { game, inTurn, approvals, store } = await boot();
    const r = await inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 20_000 });
    expect(r.text).toMatch(/waiting for approval (\d+)/);
    expect(game.console).toEqual([]);
    const id = Number(/waiting for approval (\d+)/.exec(r.text)![1]);
    // asked in a turn: the approval keeps the turn, and the approved call acts on its asker
    expect((await (await store()).getApproval(id))?.turn).toBeTypeOf("number");
    const a = await approvals.approve(id, "operator");
    expect(a.state).toBe("done");
    expect(game.online.get("Ann")!.cash).toBe(20_500);
    const gifts = await (await store()).gifts({ player: "Ann", limit: 10 });
    expect(gifts[0]).toMatchObject({ kind: "credits", amount: 20_000, person: "operator", approval: id });
  });

  it("under Official gives nothing because it was asked, refused and not parked; under Testing it gives (#323, #511)", async () => {
    const official = await boot(undefined, { ruleset: "official" });
    const refused = await official.inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 100 });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("this server's ruleset (Official) gives nothing because it was asked");
    expect(official.game.console).toEqual([]);
    expect(await (await official.store()).approvals({})).toEqual([]);
    // the same tell under Testing is given: every player may ask for themselves
    const testing = await boot(undefined, { ruleset: "testing" });
    expect((await testing.inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 100 })).text).not.toMatch(/^error/);
    expect(testing.game.online.get("Ann")!.cash).toBe(600);
    // Custom: gifts when asked never, the rest as before
    const custom = await boot(undefined, { ruleset: "custom", rules: { ...CUSTOM_BASE, askedGifts: "never" } });
    expect((await custom.inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 100 })).text).toContain("(Custom) gives nothing because it was asked");
    // a move is no gift, but under Official nobody asks for themselves: a tell queued before the switch is refused when
    // its call is made, whatever routed it (#510)
    expect((await official.inTurn("ann", "player", { action: "revive", player: "Ann" })).text).toContain('the rule "What a player may ask for themselves" (Nobody) of this server\'s ruleset (Official) lets nobody ask for it');
    expect((await testing.inTurn("ann", "player", { action: "revive", player: "Ann" })).text).not.toMatch(/^error/);
  });

  it("checks who may ask for themselves when a call runs: a parked call approved after the rule was tightened is refused (#510)", async () => {
    // Custom, the team asking for themselves and the caps held: a grant over the cap waits
    const { game, inTurn, approvals, store, settings } = await boot();
    const r = await inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 20_000 });
    const id = Number(/waiting for approval (\d+)/.exec(r.text)?.[1]);
    expect(id).toBeGreaterThan(0);
    // a person sets the server to Official before anyone approves it
    await saveRuleset(settings, { ruleset: "official" }, "operator", "2026-12-11T00:01:00.000Z");
    const a = await approvals.approve(id, "operator");
    expect(a.state).not.toBe("done");
    expect(game.online.get("Ann")!.cash).toBe(500);
    expect(game.console).toEqual([]);
    // Bob, no admin, where the team alone asks for themselves: refused when his call is made
    const team = await boot(undefined, { admins: ["ann"] });
    expect((await team.inTurn("bob", "player", { action: "revive", player: "Bob" })).text).toMatch(/lets the team alone ask for it, and bob is not on the team/);
  });

  it("acts on the one who asked only, even where a Custom ruleset lets the team touch another player (#510)", async () => {
    const { game, inTurn } = await boot(undefined, { ruleset: "custom", rules: { ...CUSTOM_BASE, forSelf: "everyone", forOthers: "everyone" } });
    for (const [tool, args] of [
      ["grant", { kind: "credits", player: "Bob", amount: 100 }],
      ["player", { action: "revive", player: "Bob" }],
      ["spawn", { action: "place", player: "Bob", template: "rancor" }],
    ] as const) {
      const r = await inTurn("ann", tool, args);
      expect(r.isError, tool).toBe(true);
      expect(r.text, tool).toBe(`error: this turn was started by ann, and the staff role acts on ann only: ${tool} for bob is refused, whatever the Rules say of another player, and not kept for approval`);
    }
    expect(game.console).toEqual([]);
    expect(game.online.get("Bob")!.cash).toBe(0);
    // her own is made
    expect((await inTurn("ann", "player", { action: "revive", player: "Ann" })).text).not.toMatch(/^error/);
  });

  it("holds a grant above the cap for a person, and under Personal (reward caps and budgets off) gives it (#426, #511)", async () => {
    const held = await boot(undefined, { creditsCap: 1000 });
    expect((await held.inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 5000 })).text).toMatch(/waiting for approval \d+[\s\S]*above the cap of 1000/);
    expect(held.game.online.get("Ann")!.cash).toBe(500);
    const personal = await boot(undefined, { ruleset: "personal", creditsCap: 1000 });
    expect((await personal.inTurn("ann", "grant", { kind: "credits", player: "Ann", amount: 5000 })).text).not.toMatch(/waiting for approval|^error/);
    expect(personal.game.online.get("Ann")!.cash).toBe(5500);
  });

  it("holds what a protected character asks for itself by the Rules, as anyone's: done where they let it, refused where they do not, never parked (#511)", async () => {
    const owner = (g: MadeUpCore3) => g.online.set("Owner", { zone: "tatooine", x: 0, y: 0, cash: 0, items: [] });
    for (const ruleset of ["custom", "testing", "personal"]) {
      const { game, inTurn, store } = await boot(owner, { ruleset });
      expect((await inTurn("owner", "player", { action: "revive", player: "Owner" })).text).not.toMatch(/waiting for approval|^error/);
      expect((await inTurn("owner", "grant", { kind: "credits", player: "Owner", amount: 100 })).text).toBe("Owner is given 100 credits (cash; they had 0).");
      expect(game.online.get("Owner")!.cash).toBe(100);
      expect(await (await store()).approvals({})).toEqual([]);
      // Core3's Game Master can act on its asker only.
      expect((await inTurn("ann", "player", { action: "revive", player: "Owner" })).text).toMatch(/acts on ann only/);
    }
    // under Official nobody asks for themselves, the protected character included: refused with the rule, not parked
    const official = await boot(owner, { ruleset: "official" });
    const refused = await official.inTurn("owner", "player", { action: "revive", player: "Owner" });
    expect(refused.text).toContain('the rule "What a player may ask for themselves" (Nobody) of this server\'s ruleset (Official) lets nobody ask for it');
    expect(official.game.console).toEqual([]);
    expect(await (await official.store()).approvals({})).toEqual([]);
  });

  it("gives an item the scripts define, refuses one they do not and every terminal", async () => {
    const { game, inTurn } = await boot();
    const r = await inTurn("ann", "grant", { kind: "item", player: "Ann", template: "object/tangible/food/crafted/dessert_bofa_treat.iff", count: 2 });
    expect(r.text).toBe("Ann is given 2 object/tangible/food/crafted/dessert_bofa_treat.iff into their inventory.");
    expect(game.online.get("Ann")!.items).toHaveLength(2);
    expect((await inTurn("ann", "grant", { kind: "item", player: "Ann", template: "object/tangible/made_up/nothing.iff" })).text).toMatch(/do not define/);
    expect((await inTurn("ann", "grant", { kind: "item", player: "Ann", template: "object/tangible/terminal/terminal_character_builder.iff" })).text).toMatch(/terminals are never given/);
    expect((await inTurn("ann", "grant", { kind: "item", player: "Ann", template: "object/tangible/food/crafted/dessert_bofa_treat.iff", count: 6 })).text).toMatch(/waiting for approval/);
  });

  it("spawns creatures on a ring around the asker, keeps them under the asker's tag, and clears them", async () => {
    const { game, inTurn } = await boot();
    const r = await inTurn("ann", "spawn", { action: "place", player: "Ann", template: "rancor", count: 3, distance: 10 });
    expect(r.text).toBe("3 rancor spawned around Ann on tatooine, 10 m out. spawn action=clear player=Ann removes them.");
    const kept = [...game.spawned.values()];
    expect(kept.map((s) => s.event)).toEqual([staffEvent("Ann"), staffEvent("Ann"), staffEvent("Ann")]);
    for (const s of kept) expect(Math.hypot(s.x - 100, s.y - 200)).toBeCloseTo(10, 0);
    expect((await inTurn("ann", "spawn", { action: "list", player: "Ann" })).text).toMatch(/^3 spawned for Ann/);
    expect((await inTurn("ann", "spawn", { action: "clear", player: "Ann" })).text).toBe("3 creature(s) spawned for Ann removed.");
    expect(game.spawned.size).toBe(0);
  });

  it("refuses a creature the scripts do not name, and a character indoors, without spawning", async () => {
    const { game, inTurn } = await boot((g) => (g.online.get("Bob")!.parent = "77"));
    expect((await inTurn("ann", "spawn", { action: "place", player: "Ann", template: "made_up_beast" })).text).toMatch(/name no creature made_up_beast/);
    expect((await inTurn("bob", "spawn", { action: "place", player: "Bob", template: "rancor" })).text).toMatch(/inside a building or a ship/);
    expect(game.spawned.size).toBe(0);
  });

  it("warps on the asker's planet and revives", async () => {
    const { game, inTurn } = await boot((g) => (g.online.get("Ann")!.dead = true));
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", x: 3500, y: -4800 })).text).toBe("Ann is warped to x=3500 y=-4800 on tatooine, from x=100 y=200.");
    expect(game.online.get("Ann")).toMatchObject({ x: 3500, y: -4800 });
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", x: 9000, y: 0 })).isError).toBe(true);
    expect((await inTurn("ann", "player", { action: "revive", player: "Ann" })).text).toBe("Ann is revived.");
    expect(game.online.get("Ann")!.dead).toBe(false);
  });

  it("warps to another planet the server has loaded, after a dry run that moves nobody (Core3 #118)", async () => {
    const { game, inTurn } = await boot();
    const moves = () => game.snippets.filter((s) => s.includes(":_move("));
    const r = await inTurn("ann", "player", { action: "warp", player: "Ann", planet: "Naboo", x: -4858, y: 4164 });
    expect(r.text).toBe("Ann is warped to naboo at x=-4858 y=4164, from tatooine x=100 y=200.");
    expect(game.online.get("Ann")).toMatchObject({ zone: "naboo", x: -4858, y: 4164 });
    // the dry run first, then the move, both naming the planet
    expect(moves()).toHaveLength(2);
    expect(moves()[0]).toContain('zone = "naboo", x = -4858, y = 4164, z = "auto", parent = 0, dry = true');
    expect(moves()[1]).toContain('zone = "naboo", x = -4858, y = 4164, z = "auto", parent = 0})');
    // the planet they are on: the call of before, with no zone and no dry run
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", planet: "naboo", x: -4800, y: 4100 })).text).toBe("Ann is warped to x=-4800 y=4100 on naboo, from x=-4858 y=4164.");
    expect(moves()[2]).not.toContain("zone =");
  });

  it("refuses a planet that is not loaded, a space zone, and a server that cannot move between planets, moving nobody", async () => {
    const { game, inTurn } = await boot();
    const where = () => ({ ...game.online.get("Ann") });
    const start = where();
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", planet: "dantooine", x: 1, y: 2 })).text).toBe("error: dantooine is not loaded on this server, so nobody can be moved there. Nothing was moved");
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", planet: "space_naboo", x: 1, y: 2 })).text).toMatch(/planet: a ground planet as the game names it/);
    // an older module that refuses the field
    game.zoneMoves = "refuses";
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", planet: "naboo", x: 1, y: 2 })).text).toMatch(/this server cannot move between planets.*Nothing was moved/);
    // an older module that ignores it: its dry run answers for the planet she is on, and nothing is sent after it
    game.zoneMoves = "ignores";
    const before = game.snippets.length;
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", planet: "naboo", x: 1, y: 2 })).text).toMatch(/this server cannot move between planets.*Nothing was moved/);
    expect(game.snippets.slice(before).filter((s) => s.includes(":_move("))).toHaveLength(1);
    expect(where()).toEqual(start);
    // a warp on her own planet still works on that server
    expect((await inTurn("ann", "player", { action: "warp", player: "Ann", x: 3500, y: -4800 })).text).toBe("Ann is warped to x=3500 y=-4800 on tatooine, from x=100 y=200.");
  });

  it("reads the scripts and the documents, never the configuration", async () => {
    const { inTurn } = await boot();
    expect((await inTurn("ann", "read", { path: "conf/config.lua" })).text).toMatch(/reads scripts\/, doc\/, docs\/ only/);
  });
});

describe("the developer's approvals in place of confirmed_by_owner", () => {
  it("an override waits for a person, then runs as approved", async () => {
    const { game, options, approvals } = await boot();
    const r = await runTool(options, "override", { action: "put", path: "managers/loot_manager.lua", content: "yellowChance = 1" }, { id: "1", client: "agent" });
    expect(r.text).toMatch(/waiting for approval (\d+)/);
    expect(game.overrides.size).toBe(0);
    const id = Number(/waiting for approval (\d+)/.exec(r.text)![1]);
    expect((await approvals.approve(id, "operator")).state).toBe("done");
    expect([...game.overrides.keys()]).toEqual([`${TEST_CONFIG.agentScriptsDir}/managers/loot_manager.lua`]);
  });

  it("what the Approvals page lists as running without asking runs: each example of held.ts, under the default policy (#428)", async () => {
    const { options } = await boot();
    const whom: Record<string, Record<string, unknown>> = { inspect: { player: "Ann" }, tell: { name: "Ann", text: "The event starts in five minutes." }, grant: { player: "Ann", amount: 500 } };
    for (const [i, u] of UNASKED.entries()) {
      expect(whom[u.tool], u.tool).toBeDefined();
      const r = await runTool(options, u.tool, { ...whom[u.tool], ...u.args }, { id: `u${i}`, client: "agent" });
      expect(r.text, u.what).not.toMatch(/waiting for approval/);
      expect(r.isError, `${u.what}: ${r.text}`).toBe(false);
    }
  });

  it("a dangerous eval and a restart wait, and nothing reaches the game", async () => {
    const { game, options } = await boot();
    expect((await runTool(options, "eval", { code: "return 1", mode: "dangerous" }, { id: "1", client: "agent" })).text).toMatch(/waiting for approval/);
    expect((await runTool(options, "restart", { action: "restart" }, { id: "2", client: "agent" })).text).toMatch(/waiting for approval/);
    expect(game.console).toEqual([]);
  });

  it("a developer set to ask nobody on Connect a coding agent runs at once", async () => {
    const { game, options, settings } = await boot();
    await saveMode(BOOK, settings, "developer", { policy: "none" }, "operator", "T");
    expect(await policyNow(BOOK, settings, "developer")).toBe("none");
    const r = await runTool(options, "override", { action: "put", path: "managers/loot_manager.lua", content: "yellowChance = 1" }, { id: "1", client: "agent" });
    expect(r.text).toMatch(/^installed managers\/loot_manager\.lua/);
    expect(game.overrides.size).toBe(1);
  });
});

describe("ring", () => {
  it("puts each point at the distance, facing the centre", () => {
    const points = ring(0, 0, 4, 10);
    for (const p of points) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 0);
    expect(points[0]).toMatchObject({ x: 10, y: 0, heading: 270 });
  });
});
