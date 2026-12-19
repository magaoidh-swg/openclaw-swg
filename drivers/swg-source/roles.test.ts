// The modes: what each role holds, what it may never do, who it may act on, and that an old role
// name still connects. What a role's calls do against the game is in story.test.ts.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { MCP_PATH, serveHttp, type McpOptions } from "../../packages/core/mcp.ts";
import { changesSomething, PLAYER_ARGS, playersNamed } from "./changes.ts";
import { guidePrompts, guideResources } from "./guides.ts";
import { instructions } from "./instructions.ts";
import { DEFINED_AGENTS } from "../../packages/core/agents.ts";
import { BOOK, CLASSES, DEVELOPER, holds, INSIDE_MODES, LISTED_MODES, MODES, PARAMETERS, refusal, roleNamed, roleOptions, ROLES, roleTokens, serviceDecision, tokenVariable, WORDS_ROLES } from "./roles.ts";
import { asCalled, classGaps, classOf, limitProblems, limitsText, roleTokensIn, type Role } from "../../packages/core/roles.ts";
import { groupOf, mustStay, switchedOffRefusal, TOOL_GROUPS } from "../../packages/core/agent-tools.ts";
import { narrowed, webAgentTools } from "../../packages/core/agent-tools-now.ts";
import { offeredNow, runTool } from "../../packages/core/mcp.ts";
import { createTools, resolveSettings } from "./tools.ts";
import { nearbyPlayers } from "./rehearsal.ts";
import { OFFICIAL, PRESETS } from "../../packages/core/ruleset.ts";

const settings = resolveSettings({ serverContainer: "nge" });
const base: McpOptions = {
  name: "swg-gamemaster (swg-source)",
  version: "0.0.0",
  instructions: instructions(settings),
  role: "developer",
  tools: createTools(settings, createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 })),
  resources: guideResources(),
  prompts: guidePrompts(),
};
const role = (name: string) => roleNamed(name)!;
const toolsOf = (name: string) => [...(role(name).tools as readonly string[])];

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

/** Tools that give, change a character, run code, read the database or stop the server. */
const ADMIN = ["grant", "player", "quest", "faction", "badge", "collection", "objvar", "lots", "spawn", "undo", "eval", "qatool", "sql", "console", "backup", "restart", "broadcast", "stop"];

describe("what a role may read", () => {
  const text = async (r: Promise<{ content: Array<{ text: string }> }> | { content: Array<{ text: string }> }) => (await r).content[0]?.text ?? "";

  it("refuses the server's configuration, and paths that climb out of the data", async () => {
    for (const name of ["author", "gamemaster"]) {
      const view = roleOptions(base, role(name));
      const read = view.tools.find((t) => t.name === "read")!;
      const find = view.tools.find((t) => t.name === "find")!;
      expect(read.description).toContain("reads the game's data only: dsrc/, serverdata/");
      expect(await text(read.execute("1", { path: "exe/linux/localOptions.cfg" }))).toMatch(/^error: this role reads the game's data only .* exe\/linux\/localOptions\.cfg is outside it$/);
      expect(await text(read.execute("1", { path: "/exe/linux/localOptions.cfg" }))).toContain("is outside it");
      expect(await text(read.execute("1", { path: "dsrc/../exe/linux/localOptions.cfg" }))).toContain("is outside it");
      expect(await text(find.execute("1", { pattern: "password", path: "exe" }))).toContain("is outside it");
      // inside the data the call goes on to the server (which is not there in this test)
      expect(await text(read.execute("1", { path: "dsrc/sku.0/sys.server/compiled/game/datatables/mob/creatures.tab" }))).not.toContain("is outside it");
      expect(await text(find.execute("1", { pattern: "tusken" }))).not.toContain("is outside it");
    }
  });

  it("leaves the developer's and QA's tools as they are", async () => {
    for (const view of [base, roleOptions(base, DEVELOPER), roleOptions(base, role("qa"))]) {
      const read = view.tools.find((t) => t.name === "read")!;
      expect(read.description).not.toContain("In your role");
      expect(await text(read.execute("1", { path: "exe/linux/localOptions.cfg" }))).not.toContain("is outside it");
    }
  });
});

describe("modes", () => {
  it("each has its agent, defined by the product, and no agent is defined for a mode that does not exist", () => {
    // `staff` is Core3's Game master (#510): this driver has none
    expect(DEFINED_AGENTS.map((d) => d.mode).filter((m) => m !== "staff").sort()).toEqual(MODES.map((r) => r.name).sort());
    // every agent runs here (issue #229) but QA and the developer, which are programs a person runs; a mode the developer holds is never one a tell reaches
    expect(DEFINED_AGENTS.filter((d) => d.runs === "here" && d.mode !== "staff").map((d) => d.mode)).toEqual(["gamemaster", "support", "narrator", "author", "reviewer"]);
  });

  it("fold the narrator into the Game Master (#326): off every list, the words-only role of a Game Master name, and its own key opens it alone", () => {
    expect(LISTED_MODES.map((r) => r.name)).toEqual(["developer", "qa", "support", "gamemaster", "author", "reviewer"]);
    expect(WORDS_ROLES).toEqual({ gamemaster: "narrator" });
    // its agent is kept, and listed nowhere
    expect(DEFINED_AGENTS.find((d) => d.mode === "narrator")?.hidden).toBe(true);
    // the runner still runs it, for a Game Master name set to words only
    expect(INSIDE_MODES).toContain("narrator");
    // SWG_MCP_TOKEN_NARRATOR keeps opening the narrator's words: never a former name of the Game Master, which would open quests and the world
    expect(role("gamemaster").was ?? []).not.toContain("narrator");
    expect(roleNamed("narrator")?.name).toBe("narrator");
    const { tokens } = roleTokensIn({ modes: MODES }, (name) => (name === "narrator" ? "a-narrator-token" : undefined));
    expect(tokens.map((t) => t.role.name)).toEqual(["narrator"]);
  });

  it("are developer, qa, support, gamemaster, author, reviewer and narrator: the Sandbox is merged into the Game Master (#510)", () => {
    expect(MODES.map((r) => r.name)).toEqual(["developer", "qa", "support", "gamemaster", "author", "reviewer", "narrator"]);
    expect(MODES.map((r) => [r.name, r.policy, r.acts])).toEqual([
      ["developer", "none", "anyone"],
      ["qa", "none", "test"],
      ["support", "all", "anyone"],
      // never none: the budgets, the caps and the protected characters wait for a person (issue #144)
      ["gamemaster", "risky", "anyone"],
      ["author", "risky", "nobody"],
      // reads feedback and drafts proposals: it holds no tool that changes the game (#144, slice 7)
      ["reviewer", "risky", "nobody"],
      ["narrator", "risky", "anyone"],
    ]);
    expect(MODES.map((r) => tokenVariable(r.name))).toEqual(["SWG_MCP_TOKEN", "SWG_MCP_TOKEN_QA", "SWG_MCP_TOKEN_SUPPORT", "SWG_MCP_TOKEN_GAMEMASTER", "SWG_MCP_TOKEN_AUTHOR", "SWG_MCP_TOKEN_REVIEWER", "SWG_MCP_TOKEN_NARRATOR"]);
  });

  it("the developer is the main token: the whole server, under the name developer", () => {
    const view = roleOptions(base, DEVELOPER);
    expect(view.tools).toBe(base.tools);
    expect(view.role).toBe("developer");
    expect(view.limits).toBeUndefined();
    expect(base.tools.every((t) => holds(DEVELOPER, t.name))).toBe(true);
    expect(roleNamed("gm")).toBe(DEVELOPER);
  });

  it("says of every limit of every role whether it is a refusal or a bound (#468)", () => {
    expect(limitProblems(MODES)).toEqual([]);
    // the check itself: a limit with no kind, a refusal that refuses nothing, a bound that opens with a refusal
    const odd = { ...ROLES[0], name: "odd", limits: [{ text: "It reads." } as never, { kind: "refusal" as const, text: "It reads the logs." }, { kind: "bound" as const, text: "No credits." }] } as Role;
    expect(limitProblems([odd])).toEqual([
      'odd: "It reads." does not say whether it is a refusal or a bound',
      'odd: "It reads the logs." is a refusal that does not say what is never done',
      'odd: "No credits." is a bound that opens with what is never done',
    ]);
    // an agent is told every limit, in the role's order, whichever kind it is
    for (const r of ROLES) expect(roleOptions(base, r).instructions, r.name).toContain(`Your limits, which this server enforces: ${limitsText(r)} Who you may act on:`);
    // a sentence that held both is two limits, each with its kind: what Support does for a player, and what it never does
    const kinds = (name: string) => Object.fromEntries((ROLES.find((r) => r.name === name)?.limits ?? []).map((l) => [l.text, l.kind]));
    expect(kinds("support")["A player is never killed, frozen, made invulnerable or stripped of skills."]).toBe("refusal");
    expect(kinds("support")["A player is moved, healed, revived or unfrozen, or given a waypoint."]).toBe("bound");
    expect(kinds("gamemaster")["A player is never killed, frozen, made invulnerable or stripped of skills."]).toBe("refusal");
    expect(kinds("gamemaster")["A player is moved, healed, revived, cleared of buffs or given a waypoint. Creatures are spawned around a character."]).toBe("bound");
  });

  for (const r of ROLES) {
    it(`${r.name}: its tools and no other, its limits and its prompt in what the agent is told`, () => {
      const view = roleOptions(base, r);
      const names = view.tools.map((t) => t.name);
      expect(names.sort()).toEqual([...(r.tools as readonly string[])].sort());
      expect(new Set(names).size).toBe(names.length);
      expect(view.tools.length).toBeLessThan(base.tools.length);
      expect(view.role).toBe(r.name);
      expect(view.instructions.startsWith(`You are connected in the ${r.name} role`)).toBe(true);
      expect(view.instructions).toContain(`Your limits, which this server enforces: ${r.limits[0]?.text}`);
      expect(view.instructions).toContain(`Who you may act on: ${r.actsText}`);
      expect(view.instructions).toContain(instructions(settings));
      expect(view.prompts).toEqual([expect.objectContaining({ name: "system_prompt", text: r.prompt })]);
      expect(view.resources?.find((x) => x.uri === "swg://prompts/system")?.text).toBe(r.prompt);
      expect(view.resources?.length).toBe(base.resources?.length);
      // a tool an `only` or a `free` names is one the role holds
      for (const tool of [...Object.keys(r.only ?? {}), ...(r.free ?? [])]) expect(r.tools).toContain(tool);
      // no prompt names a tool its role does not hold
      // (a tool is named in a prompt by how it is called: `story action=list`, `catalog kind=place`)
      const everyTool = new Set(base.tools.map((t) => t.name));
      for (const [, named] of r.prompt.matchAll(/\b([a-z_]+) [a-z_]+=/g)) if (named && everyTool.has(named)) expect(r.tools, `${r.name}'s prompt names ${named}`).toContain(named);
    });
  }

  it("the game master holds the story tools of the director and the stage manager, the Sandbox's requests, and nothing of code, the database or the server", () => {
    const gm = toolsOf("gamemaster");
    for (const tool of ["story", "scene", "actor", "scene_events", "chronicle", "prop", "narrate", "arc", "world", "lore", "catalog", "history", "events"]) expect(gm).toContain(tool);
    // the Sandbox merged in (#510): its tools are the Game Master's, with what it held of player
    for (const tool of ["player", "grant", "spawn", "collection", "badge", "faction", "quest", "lots", "tell", "inventory"]) expect(gm, tool).toContain(tool);
    expect(gm.filter((n) => ADMIN.includes(n))).toEqual(["player", "grant", "spawn", "collection", "badge", "faction", "quest", "lots"]);
    expect(roleNamed("gamemaster")?.only?.player?.values).toEqual(["heal", "revive", "warp", "clearbuffs", "waypoint", "waypoint_remove", "waypoints"]);
    expect(roleNamed("staff")).toBeUndefined();
    for (const tool of ["eval", "sql", "console", "restart", "backup", "objvar", "qatool", "activity", "broadcast", "undo"]) expect(gm).not.toContain(tool);
  });

  it("no role but the developer and QA holds a tool that runs code, reads the database or stops the server", () => {
    const holders = (tool: string) => ROLES.filter((r) => holds(r, tool)).map((r) => r.name);
    for (const tool of ["eval", "sql", "console", "qatool"]) expect(holders(tool)).toEqual(["qa"]);
    for (const tool of ["restart", "backup", "broadcast", "stop", "undo"]) expect(holders(tool)).toEqual([]);
    expect(holders("grant")).toEqual(["qa", "support", "gamemaster"]);
    expect(holders("spawn")).toEqual(["qa", "gamemaster"]);
    expect(holders("actor")).toEqual(["gamemaster"]);
    expect(holders("scene")).toEqual(["gamemaster"]);
    expect(holders("chronicle")).toEqual(["qa", "support", "gamemaster"]);
    expect(holders("draft")).toEqual(["author"]);
    expect(holders("lore")).toEqual(["qa", "support", "gamemaster", "author", "reviewer", "narrator"]);
    expect(holders("narrate")).toEqual(["gamemaster", "narrator"]);
    // the author and the narrator hold nothing that changes a character
    expect([...toolsOf("author"), ...toolsOf("narrator")].filter((n) => ADMIN.includes(n))).toEqual([]);
  });

  it("every role reads the news; only the game master and the developer write a headline or take one out", async () => {
    const refused = /^writing or removing a headline is not this role's: the game master does it/;
    for (const r of MODES) {
      expect(holds(r, "news"), r.name).toBe(true);
      const add = await refusal(r, "news", { action: "add", text: "The fair opens in Theed." });
      const remove = await refusal(r, "news", { action: "remove", id: "n-00000000" });
      if (r.name === "gamemaster" || r.name === "developer") expect([add, remove]).toEqual([undefined, undefined]);
      else {
        expect(add).toMatch(refused);
        expect(remove).toMatch(refused);
      }
      // reading is every role's
      expect(await refusal(r, "news", { planet: "naboo" })).toBeUndefined();
      expect(await refusal(r, "news", { action: "read" })).toBeUndefined();
    }
    // the game master's headline reaches the tool, where it waits for a person (the approvals tests park and approve one)
    const news = roleOptions(base, role("gamemaster")).tools.find((t) => t.name === "news")!;
    await expect(news.execute("1", { action: "add", text: "The fair opens in Theed." })).rejects.toThrow(/needs a person's approval: a headline is read by every player/);
  });

  it("refuses a role that names a tool the server does not have", () => {
    expect(() => roleOptions(base, { ...role("narrator"), tools: ["no_such_tool"] })).toThrow(/does not have: no_such_tool/);
  });
});

describe("an agent's tools, switched off one by one (#427)", () => {
  it("are chosen for the agents a page lists whose role names its tools, and every one of their tools stands under a heading", () => {
    expect(narrowed(BOOK).map((r) => r.name)).toEqual(["qa", "support", "gamemaster", "author"]);
    const headings = TOOL_GROUPS.map((g) => g.id);
    for (const r of narrowed(BOOK)) {
      for (const tool of r.tools as readonly string[]) {
        // "other" is what a tool reads as until roles.ts says what it is (TOOL_GROUP): a new tool gets its line there
        expect(groupOf(BOOK, tool), `${r.name}: ${tool}`).not.toBe("other");
        expect(headings).toContain(groupOf(BOOK, tool));
      }
    }
    expect(Object.fromEntries(["inspect", "grant", "tell", "player", "world", "chronicle", "ticket", "draft", "eval"].map((t) => [t, groupOf(BOOK, t)]))).toEqual({ inspect: "reads", grant: "gifts", tell: "messages", player: "characters", world: "world", chronicle: "stories", ticket: "tickets", draft: "writing", eval: "code" });
  });

  it("what must stay: Support's ticket and its own words to a player, and nothing of any other agent", () => {
    expect(Object.keys(mustStay(role("support")))).toEqual(["ticket", "tell"]);
    for (const name of ["qa", "gamemaster", "author"]) expect(mustStay(role(name)), name).toEqual({});
  });

  it("the page's list of this server has each agent with its count, each tool with its first line and what the role holds of it", () => {
    const words = base.tools.map((t) => ({ name: t.name, ...(t.label ? { label: t.label } : {}), description: t.description }));
    const saved = { "agent.tools.off.support": { value: '["grant","sql"]', by: "operator", updated: "2026-12-18T10:00:00.000Z" } };
    const view = webAgentTools(BOOK, saved, { ruleset: "custom" }, words);
    expect(view.agents.map((a) => [a.title, a.total, a.off])).toEqual([
      ["Tester", toolsOf("qa").length, 0],
      ["Support", toolsOf("support").length, 1],
      ["Game master", toolsOf("gamemaster").length, 0],
      ["Writer", toolsOf("author").length, 0],
    ]);
    const support = view.agents[1]?.tools ?? [];
    expect(support.find((t) => t.name === "grant")).toMatchObject({ group: "gifts", on: false, only: { arg: "kind", values: ["static_item", "template"] } });
    expect(support.filter((t) => t.locked).map((t) => t.name)).toEqual(["ticket", "tell"]);
    for (const a of view.agents) for (const t of a.tools) expect(t.about.length, `${a.mode}: ${t.name}`).toBeGreaterThan(10);
    expect(view.groups.map((g) => g.id)).toEqual(["reads", "messages", "gifts", "characters", "world", "stories", "tickets", "writing", "code"]);
    // a tool is a read for the agent that may only read with it: the news for all but the Game Master, QA's stories
    const heading = (mode: string, tool: string) => view.agents.find((a) => a.mode === mode)?.tools.find((t) => t.name === tool)?.group;
    expect([heading("gamemaster", "news"), heading("support", "news"), heading("author", "news")]).toEqual(["messages", "reads", "reads"]);
    expect([heading("qa", "story"), heading("qa", "world"), heading("gamemaster", "story"), heading("gamemaster", "world")]).toEqual(["reads", "reads", "stories", "world"]);
    expect([heading("support", "chronicle"), heading("support", "lore"), heading("qa", "eval")]).toEqual(["stories", "reads", "code"]);
  });

  it("the guard is the same code for every role of this driver: off the list, refused when called, and the narrator follows the Game Master's row", async () => {
    const off: Record<string, string[]> = { gamemaster: ["narrate", "scene"], support: ["grant"] };
    const ctx = { testCharacters: () => [], toolsOff: (mode: string) => off[mode] ?? [] };
    /** What a view offers now, and the role's own list without some tools: both in one order. */
    const offered = async (name: string) => (await offeredNow(roleOptions(base, role(name), ctx))).tools.map((t) => t.name).sort();
    const without = (name: string, ...gone: string[]) => toolsOf(name).filter((t) => !gone.includes(t)).sort();
    const gm = roleOptions(base, role("gamemaster"), ctx);
    const told = await offeredNow(gm);
    expect(await offered("gamemaster")).toEqual(without("gamemaster", "narrate", "scene"));
    expect(without("gamemaster", "narrate", "scene")).toHaveLength(toolsOf("gamemaster").length - 2);
    expect(/Your tools are ([^.]*)\./.exec(told.instructions)?.[1]?.split(", ")).toEqual(told.tools.map((t) => t.name));
    expect((await runTool(gm, "scene", { action: "list" }, { id: "1", client: "agent" })).text).toBe(`error: ${switchedOffRefusal("scene")}`);
    // the words-only part of the Game Master (#326) has no row of its own
    const narrator = roleOptions(base, role("narrator"), ctx);
    expect(toolsOf("narrator")).toContain("narrate");
    expect(await offered("narrator")).toEqual(without("narrator", "narrate"));
    expect((await runTool(narrator, "narrate", { player: "kira", text: "The wind rises." }, { id: "2", client: "agent" })).text).toBe(`error: ${switchedOffRefusal("narrate")}`);
    // another agent's row is its own
    expect(await offered("support")).toEqual(without("support", "grant"));
  });
});

describe("the service's own call about one character (#396's countdown bar)", () => {
  it("is decided by the Game master's view: a tool a person switched off is refused, and said once before any character", async () => {
    const gm = role("gamemaster");
    const args = { player: "kira", how: "timer", text: "The Pass: Hold the pass ends in", seconds: 3600, elapsed: 1800 };
    const on = serviceDecision(base, gm, { testCharacters: () => [], toolsOff: () => [] });
    expect(await on.off("narrate")).toBeUndefined();
    expect(await on.check("narrate", args, "Kira")).toBeUndefined();
    const off = serviceDecision(base, gm, { testCharacters: () => [], toolsOff: (mode: string) => (mode === "gamemaster" ? ["narrate"] : []) });
    expect(await off.off("narrate")).toBe(switchedOffRefusal("narrate"));
    expect(await off.check("narrate", args, "kira")).toBe(switchedOffRefusal("narrate"));
    // another tool switched off is not this one's
    const other = serviceDecision(base, gm, { testCharacters: () => [], toolsOff: () => ["scene"] });
    expect(await other.off("narrate")).toBeUndefined();
    // switches that cannot be read show nothing
    const unread = serviceDecision(base, gm, {
      testCharacters: () => [],
      toolsOff: () => {
        throw new Error("the store does not answer");
      },
    });
    expect(await unread.off("narrate")).toContain("cannot be read now (the store does not answer)");
    expect(await unread.check("narrate", args, "kira")).toBeTruthy();
  });
});

describe("a role's limits, decided from the call alone", () => {
  const test = { testCharacters: () => ["Testa"], questItem: async (name: string) => name === "item_quest_datapad" };

  it("who a call names is read from the same three arguments for every tool", () => {
    expect(playersNamed({ player: " Kira ", to: "kira", target: "Tobin", name: "ignored" })).toEqual(["kira", "tobin"]);
    expect(playersNamed({ player: "" })).toEqual([]);
    // a tool that named a character with another argument would slip past a role's target rule
    const looksLikeOne = /^(players?|characters?|to|target|who|victim|recipient|for)$/;
    for (const t of base.tools) {
      const props = Object.keys((t.parameters as { properties?: Record<string, unknown> }).properties ?? {});
      expect(props.filter((p) => looksLikeOne.test(p) && !(PLAYER_ARGS as readonly string[]).includes(p)), `${t.name} names a character with an argument the roles do not check`).toEqual([]);
    }
  });

  it("in a turn of the runner, a change acts on the player who asked and nobody else; reads are free", async () => {
    const support = role("support");
    expect(await refusal(support, "tell", { to: "tobin", text: "x" }, test, undefined, false, "kira")).toBe("this turn was started by kira, and it acts on kira only: tell for tobin touches another player, and the rule that an agent asked by a player acts on that player only lets nobody ask for it. It is refused, and not kept for approval");
    expect(await refusal(support, "tell", { to: "Kira", text: "x" }, test, undefined, false, "kira")).toBeUndefined();
    expect(await refusal(support, "inspect", { player: "tobin" }, test, undefined, false, "kira")).toBeUndefined();
    // a planned call of the asker's own ticket passes; one for another character does not, plan or not
    expect(await refusal(support, "grant", { player: "kira", kind: "static_item", name: "item_quest_datapad" }, test, undefined, true, "kira")).toBeUndefined();
    expect(await refusal(support, "grant", { player: "tobin", kind: "static_item", name: "item_quest_datapad" }, test, undefined, true, "kira")).toContain("acts on kira only");
    // outside a turn the rule is not asked
    expect(await refusal(support, "tell", { to: "tobin", text: "x" }, test)).toBeUndefined();
    // the runner answers only the modes that say so, and never one that holds every tool, code or the database
    // the Writer (author) works in the web application only (#327): no name in game, no turn
    expect(INSIDE_MODES).toEqual(["support", "gamemaster", "narrator"]);
    for (const m of INSIDE_MODES) {
      const r = role(m);
      expect(r.tools).not.toBe("all");
      expect(r.tools).not.toContain("eval");
      expect(r.tools).not.toContain("sql");
      expect(r.tools).not.toContain("console");
    }
  });

  it("the target rule: anyone, test characters only, or nobody", async () => {
    // anyone
    expect(await refusal(role("gamemaster"), "chronicle", { player: "kira", action: "create", title: "x" }, test)).toBeUndefined();
    // a scene put beside a character with a key outside a turn is held as a request is (#510): refused
    expect(await refusal(role("gamemaster"), "scene", { player: "kira" }, test)).toMatch(/^scene is a request a player makes for a character/);
    expect(await refusal(DEVELOPER, "grant", { player: "kira", kind: "credits", count: 9 }, test)).toBeUndefined();
    // test characters only: a change must name one; a read is for anyone
    const qa = role("qa");
    expect(await refusal(qa, "grant", { player: "TESTA", kind: "credits", count: 9 }, test)).toBeUndefined();
    expect(await refusal(qa, "grant", { player: "kira", kind: "credits", count: 9 }, test)).toContain("kira is not on the test list (testa)");
    expect(await refusal(qa, "tell", { to: "kira", text: "x" }, test)).toContain("kira is not on the test list");
    expect(await refusal(qa, "eval", { code: "x", undo: "y" }, test)).toContain("this call names no character");
    expect(await refusal(qa, "eval", { code: "x", mode: "read" }, test)).toBeUndefined();
    expect(await refusal(qa, "inspect", { player: "kira" }, test)).toBeUndefined();
    expect(await refusal(qa, "quest", { player: "kira", action: "list" }, test)).toBeUndefined();
    expect(await refusal(qa, "quest", { player: "kira", action: "complete", name: "x" }, test)).toContain("not on the test list");
    expect(await refusal(qa, "lots", { player: "kira" }, test)).toBeUndefined();
    expect(await refusal(qa, "lots", { player: "kira", delta: 1 }, test)).toContain("not on the test list");
    // with no context at all (nothing was set up), nobody is a test character
    expect(await refusal(qa, "grant", { player: "testa", kind: "credits", count: 9 })).toContain("(nobody yet)");
    // nobody
    expect(await refusal({ ...role("author"), tools: ["grant"] }, "grant", { player: "kira" }, test)).toBe("the author role changes no character: grant for kira is not this role's");
    expect(await refusal(role("author"), "story", { action: "open", player: "kira" }, test)).toBeUndefined();
  });

  it("support: no credits, skills or experience, one quest item at a time, a short list of fixes", async () => {
    const s = role("support");
    for (const kind of ["credits", "skill", "xp", "buff", "frog"]) expect(await refusal(s, "grant", { player: "kira", kind, name: "x", count: 1 }, test)).toMatch(/uses grant with kind=static_item, template only/);
    // what is left is a fix, and a fix is made as a call of a ticket's approved plan: `planned`, which only the service says
    const planned = (tool: string, args: Record<string, unknown>) => refusal(s, tool, args, test, undefined, true);
    expect(await planned("grant", { player: "kira", kind: "static_item", name: "item_quest_datapad" })).toBeUndefined();
    expect(await planned("grant", { player: "kira", kind: "static_item", name: "item_quest_datapad", count: 1 })).toBeUndefined();
    // a plan does not get past the role's limits either
    expect(await planned("grant", { player: "kira", kind: "credits", count: 1 })).toMatch(/uses grant with kind=static_item, template only/);
    expect(await planned("grant", { player: "kira", kind: "static_item", name: "armor_composite_helmet" })).toContain("no ground quest's task puts armor_composite_helmet into the inventory");
    expect(await planned("player", { player: "kira", action: "kill" })).toContain("action=kill is not this role's");
    expect(await refusal(s, "grant", { player: "kira", kind: "static_item", name: "item_quest_datapad", count: 2 }, test)).toContain("count must be 1");
    expect(await refusal(s, "grant", { player: "kira", kind: "static_item", name: "armor_composite_helmet" }, test)).toContain("no ground quest's task puts armor_composite_helmet into the inventory");
    expect(await refusal(s, "grant", { player: "kira", kind: "static_item" }, test)).toContain("name is required");
    // when the game cannot be asked, the item is refused
    expect(await refusal(s, "grant", { player: "kira", kind: "static_item", name: "item_quest_datapad" })).toContain("cannot be read now");
    expect(await refusal(s, "grant", { player: "kira", kind: "static_item", name: "item_quest_datapad" }, { testCharacters: () => [], questItem: async () => undefined })).toContain("cannot be read now");
    for (const action of ["heal", "revive", "warp", "unfreeze"]) expect(await planned("player", { player: "kira", action })).toBeUndefined();
    for (const action of ["kill", "freeze", "invulnerable", "vulnerable", "clearbuffs", "revoke_skills"]) expect(await refusal(s, "player", { player: "kira", action }, test)).toContain(`action=${action} is not this role's`);
    expect(await refusal(s, "player", { player: "kira" }, test)).toBe("the support role uses player with action=heal, revive, warp, unfreeze, waypoint, waypoint_remove, waypoints only");
    for (const action of ["list", "status", "grant", "complete", "clear", "signal"]) expect(await planned("quest", { player: "kira", action, name: "x" })).toBeUndefined();
    expect(await refusal(s, "chronicle", { player: "kira", action: "create" }, test)).toContain("action=status, advance only");
    expect(s.free).toEqual(["tell"]);
  });

  it("support changes the game only as a call of a ticket's approved plan; reading, the ticket and its own words are free", async () => {
    const s = role("support");
    expect(s.changes).toBe("ticket");
    expect(MODES.filter((r) => r.changes).map((r) => r.name)).toEqual(["support"]);
    const outside = /^the support role changes the game only through a ticket, and this call is not the next call of a ticket's approved plan: nothing was done, and it is not kept for approval\. Open a ticket \(ticket action=open\)/;
    const changes: Array<[string, Record<string, unknown>]> = [
      ["grant", { player: "kira", kind: "static_item", name: "item_quest_datapad" }],
      ["player", { player: "kira", action: "warp", scene: "tatooine", x: 1, z: 1 }],
      ["quest", { player: "kira", action: "complete", name: "x" }],
      ["chronicle", { player: "kira", action: "advance", chronicle: "700", task: 1 }],
    ];
    for (const [tool, args] of changes) {
      expect(await refusal(s, tool, args, test), tool).toMatch(outside);
      expect(await refusal(s, tool, args, test, undefined, true), tool).toBeUndefined();
    }
    // what changes nothing needs no ticket
    for (const [tool, args] of [["inspect", { player: "kira" }], ["quest", { player: "kira", action: "status", name: "x" }], ["chronicle", { player: "kira", action: "status" }], ["inventory", { player: "kira" }]] as Array<[string, Record<string, unknown>]>) {
      expect(await refusal(s, tool, args, test), tool).toBeUndefined();
    }
    // the ticket itself, and the role's own words to the player
    for (const action of ["open", "verify", "plan", "act", "ask", "confirm", "close", "read", "list"]) expect(await refusal(s, "ticket", { action, ticket: 1 }, test), action).toBeUndefined();
    expect(await refusal(s, "tell", { to: "kira", text: "A person is being asked." }, test)).toBeUndefined();
    expect(changesSomething("ticket", { action: "act", ticket: 1 })).toBe(false);
    // only the developer holds it besides, and the reviewer, which reads and lists tickets only
    expect(ROLES.filter((r) => holds(r, "ticket")).map((r) => r.name)).toEqual(["support", "reviewer"]);
    // no other role is held to tickets: the game master's quest is not refused for want of one
    expect(await refusal(role("gamemaster"), "chronicle", { player: "kira", action: "create" }, test)).toBeUndefined();
  });

  it("qa's eval, and the roles that keep stories but do not start them", async () => {
    const qa = role("qa");
    expect(await refusal(qa, "eval", { player: "testa", code: "x", undo: "y" }, test)).toBeUndefined();
    expect(await refusal(qa, "eval", { player: "testa", code: "x", mode: "dangerous" }, test)).toContain("mode=dangerous is not this role's");
    expect(await refusal(qa, "world", {}, test)).toBeUndefined();
    expect(await refusal(qa, "world", { action: "place" }, test)).toContain("action=list, gcw_status only");
    // reading who holds a war region changes nothing (#499)
    expect(await refusal(qa, "world", { action: "gcw_status", region: "gcw_region_tatooine_9" }, test)).toBeUndefined();
    expect(await refusal(qa, "arc", { action: "start", arc: "x" }, test)).toContain("action=list, read only");
    for (const name of ["author", "narrator"]) {
      expect(await refusal(role(name), "story", { action: "start", story: "x", player: "kira" }, test)).toContain("action=start is not this role's");
      expect(await refusal(role(name), "story", { action: "restage", story: "x" }, test)).toContain("action=restage is not this role's");
      expect(await refusal(role(name), "story", { action: "note", story: "x", text: "y" }, test)).toBeUndefined();
    }
    expect(await refusal(role("gamemaster"), "story", { action: "start", story: "x", player: "kira" }, test)).toBeUndefined();
    expect(changesSomething("eval", { mode: "read" })).toBe(false);
    expect(changesSomething("eval", {})).toBe(true);
  });
});

describe("the Game Master's requests, held by who they touch (#510)", () => {
  const test = { testCharacters: () => ["Testa"] };
  const gm = role("gamemaster");
  const under = (switches: Partial<typeof OFFICIAL>, team?: (player: string) => boolean | undefined) => ({
    ...test,
    rules: async () => ({ ruleset: "custom" as const, switches: { ...OFFICIAL, askedGifts: "yes" as const, agentGives: "anything" as const, ...switches }, from: "saved" as const }),
    ...(team ? { team: async (player: string) => team(player) } : {}),
  });
  const heal = (player: string) => ({ player, action: "heal" });

  it("refuses a request for oneself as the rule says, naming the rule, and never parks it", async () => {
    const nobody = under({ forSelf: "nobody" });
    expect(await refusal(gm, "player", heal("kira"), nobody, undefined, false, "kira")).toBe('player action=heal for kira is a request for themselves, and the rule "What a player may ask for themselves" (Nobody) of this server\'s ruleset (Custom) lets nobody ask for it. It is refused, and not kept for approval');
    // a story is no request: under the same rule the Game Master still writes kira a quest and stages a scene
    expect(await refusal(gm, "chronicle", { player: "kira", action: "create", title: "x" }, nobody, undefined, false, "kira")).toBeUndefined();
    expect(await refusal(gm, "player", { player: "kira", action: "waypoint", planet: "naboo", x: 1, z: 2 }, nobody, undefined, false, "kira")).toBeUndefined();
    expect(await refusal(gm, "player", heal("kira"), under({ forSelf: "everyone" }), undefined, false, "kira")).toBeUndefined();
  });

  it("lets the team alone ask where the rule says the team: by a name for the team, or as the game's admin", async () => {
    const team = under({ forSelf: "team" }, (p) => p === "mira");
    // kira reached it by a name for everyone, and the game says she is no admin
    expect(await refusal(gm, "player", heal("kira"), team, undefined, false, "kira")).toMatch(/\(The team\) of this server's ruleset \(Custom\) lets the team alone ask for it, and kira is not on the team\. It is refused/);
    // mira is an admin of the game; kira on the told name's own list is the team for it
    expect(await refusal(gm, "player", heal("mira"), team, undefined, false, "mira")).toBeUndefined();
    expect(await refusal(gm, "player", heal("kira"), team, undefined, false, { asker: "kira", asked: true, team: true })).toBeUndefined();
    // a game that cannot say is no yes
    const unknown = under({ forSelf: "team" }, () => undefined);
    expect(await refusal(gm, "player", heal("kira"), unknown, undefined, false, "kira")).toMatch(/the game could not confirm that kira is on the team/);
  });

  it("refuses a request that touches another player where only the asker is allowed, and lets the team where the rule says so", async () => {
    const asker = under({ forSelf: "everyone", forOthers: "nobody" }, (p) => p === "mira");
    expect(await refusal(gm, "player", heal("kira"), asker, undefined, false, "mira")).toBe('this turn was started by mira, and it acts on mira only: player for kira touches another player, and the rule "What a player may ask that touches another player" (Nobody) of this server\'s ruleset (Custom) lets nobody ask for it. It is refused, and not kept for approval');
    expect(await refusal(gm, "grant", { player: "kira", kind: "credits", count: 5 }, asker, undefined, false, "mira")).toMatch(/grant for kira touches another player/);
    const team = under({ forSelf: "everyone", forOthers: "team" }, (p) => p === "mira");
    expect(await refusal(gm, "player", heal("kira"), team, undefined, false, "mira")).toBeUndefined();
    expect(await refusal(gm, "player", heal("mira"), team, undefined, false, "kira")).toMatch(/lets the team alone ask for it, and kira is not on the team/);
    // Support is held by the same rule: its words to another player
    expect(await refusal(role("support"), "tell", { to: "kira", text: "x" }, team, undefined, false, "mira")).toBeUndefined();
  });

  it("holds what touches everyone by its own rule, and a request outside a turn by none: it is refused", async () => {
    const world = { action: "place", kind: "weather", planet: "naboo", weather: "mild" };
    expect(await refusal(gm, "world", world, under({ forWorld: "nobody" }), undefined, false, "kira")).toBe('world action=place touches everyone, and the rule "What a player may ask that touches everyone" (Nobody) of this server\'s ruleset (Custom) lets nobody ask for it: this turn was started by kira. It is refused, and not kept for approval');
    expect(await refusal(gm, "world", world, under({ forWorld: "everyone" }), undefined, false, "kira")).toBeUndefined();
    // an arc's own world change, by a person or the clock (no turn), is not a player's request
    expect(await refusal(gm, "world", world, under({ forWorld: "nobody" }))).toBeUndefined();
    // a request with no turn: refused, whatever the rules
    expect(await refusal(gm, "player", heal("kira"), under({ forSelf: "everyone" }))).toMatch(/^player is a request a player makes for a character, and the gamemaster role makes one only for the player who asked in game/);
    // and one in a turn that names nobody
    expect(await refusal(gm, "grant", { kind: "credits", count: 5 }, under({ forSelf: "everyone" }), undefined, false, "kira")).toBe("grant is a request for a character, and this call names none: give kira, who asked, as the player");
  });

  it("makes no request in a turn the game started, whatever the name's access or the rule (S1)", async () => {
    // a scene's moment, a quest's report, a login: the turn is about kira, and nobody asked
    const game = { asker: "kira", asked: false };
    const everyone = under({ forSelf: "everyone", forOthers: "everyone" }, () => true);
    for (const [tool, args] of [
      ["grant", { player: "kira", kind: "credits", count: 5 }],
      ["player", heal("kira")],
      ["spawn", { player: "kira", mobile: "krayt_dragon", count: 3 }],
      ["quest", { player: "kira", action: "complete", name: "legacy_head_start" }],
      ["story", { player: "kira", action: "rehearsal", move: "next" }],
    ] as const) {
      expect(await refusal(gm, tool, args, everyone, undefined, false, game), tool).toMatch(/is a request a player makes for a character, and this turn was started by the game about kira, not by a tell of theirs: nobody asked, so it is refused, and not kept for approval$/);
      // a team flag the service never sets for such a turn changes nothing either
      expect(await refusal(gm, tool, args, everyone, undefined, false, { ...game, team: true }), tool).toBeDefined();
    }
    // it acts on its character alone, whatever forOthers says
    expect(await refusal(gm, "narrate", { player: "tobin", how: "message", text: "x" }, everyone, undefined, false, game)).toMatch(/^this turn was started by the game about kira, not by a player's tell: it acts on kira only/);
    // its story work goes on: a scene and a prop for the story that woke it (#543), a quest it writes, words, a waypoint
    const woken = { ...everyone, turnStory: async (n: number) => (n === 7 ? "st-pell" : undefined) };
    expect(await refusal(gm, "scene", { player: "kira", scene: "ambush", mobile: "tusken_raider", hold: false, story: "st-pell" }, woken, undefined, false, { ...game, turn: 7 })).toBeUndefined();
    expect(await refusal(gm, "prop", { player: "kira", name: "A crate", story: "st-pell" }, woken, undefined, false, { ...game, turn: 7 })).toBeUndefined();
    expect(await refusal(gm, "chronicle", { player: "kira", action: "create", title: "x", rewards: [{ kind: "credits", count: 100 }] }, under({ askedGifts: "never" }), undefined, false, game)).toBeUndefined();
    expect(await refusal(gm, "player", { player: "kira", action: "waypoint", planet: "naboo", x: 1, z: 2 }, everyone, undefined, false, game)).toBeUndefined();
  });

  it("asks the game whether the asker is on the team, never the name's access (S1)", async () => {
    const asked: string[] = [];
    const team = under({ forSelf: "team" }, (p) => {
      asked.push(p);
      return p === "mira";
    });
    // no team flag from the service: the game is asked about the one who asked
    expect(await refusal(gm, "player", heal("kira"), team, undefined, false, { asker: "kira", asked: true })).toMatch(/kira is not on the team/);
    expect(await refusal(gm, "player", heal("mira"), team, undefined, false, { asker: "mira", asked: true })).toBeUndefined();
    expect(asked).toEqual(["kira", "mira"]);
  });

  it("holds a model's scene or prop as a request in a turn a player asked, whatever story it names, and outside a turn (S2)", async () => {
    const nobody = under({ forSelf: "nobody" });
    const scene = { player: "kira", scene: "ambush", mobile: "krayt_dragon", count: 6, hold: false };
    const said = 'scene for kira is a request for themselves, because it puts something beside them in a turn they asked for, whatever story it names, and the rule "What a player may ask for themselves" (Nobody) of this server\'s ruleset (Custom) lets nobody ask for it. It is refused, and not kept for approval';
    expect(await refusal(gm, "scene", scene, nobody, undefined, false, "kira")).toBe(said);
    // naming a story is no proof: the agent's notebook, or a story of the lore running for kira (one this turn may just
    // have started), changes nothing; the runner stages an approved step itself, as the service, through no role
    for (const story of ["st-notes", "st-pell"]) {
      expect(await refusal(gm, "scene", { ...scene, story }, nobody, undefined, false, "kira")).toBe(said);
      expect(await refusal(gm, "prop", { player: "kira", name: "A crate", story }, nobody, undefined, false, "kira")).toMatch(/^prop for kira is a request for themselves, because/);
    }
    // the same for another character touches another player
    expect(await refusal(gm, "scene", { ...scene, player: "kira", story: "st-pell" }, nobody, undefined, false, "mira")).toMatch(/touches another player/);
    // allowed as a request where the rule lets the asker ask for themselves
    expect(await refusal(gm, "scene", scene, under({ forSelf: "everyone" }), undefined, false, "kira")).toBeUndefined();
    // in a turn the game started for its story, it is story work for that story (#543), for its own character only
    const game = { asker: "kira", asked: false, turn: 7 };
    const woken = { ...nobody, turnStory: async (n: number) => (n === 7 ? "st-pell" : undefined) };
    expect(await refusal(gm, "scene", { ...scene, story: "st-pell" }, woken, undefined, false, game)).toBeUndefined();
    expect(await refusal(gm, "prop", { player: "kira", name: "A crate", story: "st-pell" }, woken, undefined, false, game)).toBeUndefined();
    expect(await refusal(gm, "scene", { ...scene, player: "tobin", story: "st-pell" }, woken, undefined, false, game)).toMatch(/it acts on kira only/);
    // a key outside a turn (the web application, an external agent) stages nothing: it is held as a request is
    for (const rules of [nobody, under({ forSelf: "everyone" })]) {
      expect(await refusal(gm, "scene", scene, rules)).toMatch(/^scene is a request a player makes for a character, and the gamemaster role makes one only for the player who asked in game, in a turn their tell started/);
      expect(await refusal(gm, "prop", { player: "kira", name: "A crate", story: "st-pell" }, rules)).toMatch(/^prop is a request a player makes for a character/);
    }
    expect(asCalled(BOOK, "scene", scene, undefined)).toBe("request");
    expect(asCalled(BOOK, "scene", scene, { asker: "kira", asked: true })).toBe("request");
    expect(asCalled(BOOK, "scene", scene, game, undefined, true)).toBe("story");
    expect(asCalled(BOOK, "scene", scene, game)).toBe("request");
    // an actor of a scene is directed as story; its target another player is another player
    expect(await refusal(gm, "actor", { actor: "123", do: "attack", target: "kira" }, nobody, undefined, false, "kira")).toBeUndefined();
    expect(await refusal(gm, "actor", { actor: "123", do: "attack", target: "tobin" }, nobody, undefined, false, "kira")).toMatch(/actor for tobin touches another player/);
  });

  it("counts a quest granted or completed, a badge, a collection's slot and a quest written with a reward as giving (S3)", async () => {
    const never = under({ forSelf: "everyone", askedGifts: "never" });
    for (const [tool, args] of [
      ["quest", { player: "kira", action: "grant", name: "legacy_head_start" }],
      ["quest", { player: "kira", action: "complete", name: "legacy_head_start" }],
      ["quest", { player: "kira", action: "signal", name: "legacy_head_start", signal_name: "ready" }],
      ["badge", { player: "kira", action: "grant", name: "bdg_exp_tat_krayt_skeleton" }],
      ["collection", { player: "kira", action: "add", name: "col_slot" }],
      ["chronicle", { player: "kira", action: "create", title: "x", rewards: [{ kind: "credits", count: 100 }] }],
      ["chronicle", { player: "kira", action: "create", title: "x", then: { title: "y", rewards: [{ kind: "xp", name: "combat_general", count: 50 }] } }],
    ] as const) {
      expect(await refusal(gm, tool, args, never, undefined, false, "kira"), `${tool} ${args.action}`).toMatch(/gives nothing because it was asked: .* is refused, and not kept for approval$/);
    }
    // a quest written with no reward, or a quest cleared, gives nothing
    expect(await refusal(gm, "chronicle", { player: "kira", action: "create", title: "x" }, never, undefined, false, "kira")).toBeUndefined();
    expect(await refusal(gm, "quest", { player: "kira", action: "clear", name: "legacy_head_start" }, never, undefined, false, "kira")).toBeUndefined();
    // "only what was earned": a quest of the game granted is earned by doing it, one completed by the agent is not
    const earned = under({ forSelf: "everyone", askedGifts: "yes", agentGives: "earned" });
    expect(await refusal(gm, "quest", { player: "kira", action: "grant", name: "legacy_head_start" }, earned, undefined, false, "kira")).toBeUndefined();
    for (const action of ["complete", "signal"]) {
      expect(await refusal(gm, "quest", { player: "kira", action, name: "legacy_head_start" }, earned, undefined, false, "kira")).toMatch(/gives only what was earned/);
    }
    expect(await refusal(gm, "chronicle", { player: "kira", action: "create", title: "x", rewards: [{ kind: "credits", count: 100 }] }, earned, undefined, false, "kira")).toBeUndefined();
  });

  it("gives every tool and every variant of what it does a class: action, do, how, kind, and says read only of what changes nothing", () => {
    const names = INSIDE_MODES.flatMap((mode) => toolsOf(mode));
    const { missing, wrong } = classGaps(BOOK, base.tools, names, PARAMETERS, { lots: [{ delta: 5 }] });
    expect(missing).toEqual([]);
    expect(wrong).toEqual([]);
    // the discriminators the tools have now, each with every value classed
    for (const [tool, arg] of [["actor", "do"], ["narrate", "how"], ["grant", "action"], ["player", "action"], ["story", "action"]] as const) {
      expect((CLASSES[tool] as { arg: string }).arg, tool).toBe(arg);
    }
    // the countdown bar is storytelling for the character it names, as a box is; reading a war region's score is a read (#396, #499)
    expect(classOf(BOOK, "narrate", { player: "kira", how: "timer", text: "The shuttle lifts off in", seconds: 900 })).toBe("story");
    expect(classOf(BOOK, "narrate", { player: "kira", how: "timer_close" })).toBe("story");
    expect(classOf(BOOK, "world", { action: "gcw_status", planet: "tatooine" })).toBe("read");
    // a tool the table does not know is the narrowest: a request
    expect(classOf(BOOK, "a_new_tool", {})).toBeUndefined();
    // a new variant of what a tool does, with no class, fails: a new grant action, a new thing an actor does, a new enum
    const grow = (tool: string, arg: string, value: string) =>
      base.tools.map((t) => {
        if (t.name !== tool) return t;
        const props = (t.parameters as { properties: Record<string, { enum?: string[] }> }).properties;
        return { ...t, parameters: { ...t.parameters, properties: { ...props, [arg]: { ...props[arg], enum: [...(props[arg]?.enum ?? []), value] } } } };
      });
    expect(classGaps(BOOK, grow("grant", "action", "repeat"), names, PARAMETERS).missing).toEqual(["grant action=repeat: no class"]);
    expect(classGaps(BOOK, grow("actor", "do", "strip"), names, PARAMETERS).missing).toEqual(["actor do=strip: no class"]);
    expect(classGaps(BOOK, grow("narrate", "how", "sky"), names, PARAMETERS).missing).toEqual(["narrate how=sky: no class"]);
    expect(classGaps(BOOK, grow("spawn", "mode", "swarm"), names, PARAMETERS).missing).toEqual(["spawn: its argument mode (swarm) is neither what its class is read from nor a value of the call"]);
  });
});

describe("the story tools under who-is-affected and gifts (#543)", () => {
  const gm = role("gamemaster");
  type Facts = Record<string, { for?: string; stages?: boolean; gives?: "earned"; story?: string; unknown?: string } | undefined>;
  /** The switches, and what the service's records say of each call (`callFacts`), by tool and action. */
  const under = (switches: Partial<typeof OFFICIAL>, facts: Facts = {}, woke?: string) => ({
    testCharacters: () => ["Testa"],
    rules: async () => ({ ruleset: "custom" as const, switches: { ...OFFICIAL, askedGifts: "yes" as const, agentGives: "anything" as const, ...switches }, from: "saved" as const }),
    callFacts: async (tool: string, args: Record<string, unknown>) => facts[`${tool} ${String(args.action ?? args.do ?? "")}`],
    turnStory: async (n: number) => (n === 7 ? woke : undefined),
  });
  const asked = (asker: string) => ({ asker, asked: true });
  const game = (asker: string) => ({ asker, asked: false, turn: 7 });
  const hunt = { "story start": { stages: true } };

  it("a story that spawns a hunt is held as a scene is: by who may ask for themselves, and in a game's turn only for the story that woke it", async () => {
    const start = { action: "start", plan: "the-camp-0001", player: "kira" };
    // a player's turn: a request for themselves, named by its rule
    expect(await refusal(gm, "story", start, under({ forSelf: "nobody" }, hunt), undefined, false, asked("kira"))).toBe(
      'story action=start for kira is a request for themselves, because the story spawns creatures anyone can fight, as spawn does, and the rule "What a player may ask for themselves" (Nobody) of this server\'s ruleset (Custom) lets nobody ask for it. It is refused, and not kept for approval',
    );
    expect(await refusal(gm, "story", start, under({ forSelf: "everyone" }, hunt), undefined, false, asked("kira"))).toBeUndefined();
    // a story with no hunt that spawns is story work, whatever the rule
    expect(await refusal(gm, "story", start, under({ forSelf: "nobody" }), undefined, false, asked("kira"))).toBeUndefined();
    // a game's turn: starting another story that spawns is no work of the story that woke it
    expect(await refusal(gm, "story", start, under({ forSelf: "everyone" }, hunt, "st-pell"), undefined, false, game("kira"))).toBe(
      "story action=start is a request a player makes for a character unless it is story work: it puts something into the world, which a turn the game started does only for the story that woke it (st-pell), and this call is for no story of it. It is refused, and not kept for approval",
    );
    expect(await refusal(gm, "story", start, under({ forSelf: "everyone" }), undefined, false, game("kira"))).toBeUndefined();
    // restaged: its own story's hunt, in the turn that story woke, is its story work; another story's is not
    const restage = { action: "restage", story: "st-pell" };
    const pells = { "story restage": { for: "kira", story: "st-pell", stages: true } };
    expect(await refusal(gm, "story", restage, under({ forSelf: "nobody" }, pells, "st-pell"), undefined, false, game("kira"))).toBeUndefined();
    expect(await refusal(gm, "story", restage, under({ forSelf: "nobody" }, pells, "st-other"), undefined, false, game("kira"))).toMatch(/does only for the story that woke it \(st-other\), and this call is for st-pell\. It is refused/);
    expect(await refusal(gm, "story", restage, under({ forSelf: "nobody" }, pells), undefined, false, asked("kira"))).toMatch(/^story action=restage for kira is a request for themselves, because the story spawns creatures anyone can fight/);
  });

  it("a story's start, restage or close acts on the character it is for: the plan's or the run's, whatever its arguments name", async () => {
    // the plan is for testa, and kira asked: another player
    const forTesta = { "story start": { for: "testa" } };
    expect(await refusal(gm, "story", { action: "start", plan: "the-camp-0001" }, under({ forSelf: "everyone", forOthers: "nobody" }, forTesta), undefined, false, asked("kira"))).toMatch(
      /^this turn was started by kira, and it acts on kira only: story for testa touches another player, and the rule "What a player may ask that touches another player" \(Nobody\)/,
    );
    expect(await refusal(gm, "story", { action: "start", plan: "the-camp-0001" }, under({ forOthers: "nobody" }, forTesta), undefined, false, game("kira"))).toMatch(/^this turn was started by the game about kira, not by a player's tell: it acts on kira only, and story for testa is refused/);
    // closing testa's story from kira's turn is the same; her own is hers to close
    const close = { action: "close", story: "st-testa", text: "x" };
    expect(await refusal(gm, "story", close, under({ forSelf: "everyone", forOthers: "nobody" }, { "story close": { for: "testa", story: "st-testa" } }), undefined, false, asked("kira"))).toMatch(/story for testa touches another player/);
    expect(await refusal(gm, "story", close, under({ forSelf: "nobody", forOthers: "nobody" }, { "story close": { for: "kira", story: "st-testa" } }), undefined, false, asked("kira"))).toBeUndefined();
    // what cannot be read is not guessed
    const broken = { ...under({ forSelf: "everyone" }), callFacts: async () => Promise.reject(new Error("the store is down")) };
    expect(await refusal(gm, "story", close, broken, undefined, false, asked("kira"))).toBe("what story acts on cannot be read now (the store is down): nothing was done");
    // closing is a change now, not a read: the Writer and the reviewer still cannot close one
    expect(classOf(BOOK, "story", close)).toBe("story");
  });

  it("a story whose quests pay is a gift its start promises: held by what may be given because it was asked", async () => {
    const start = { action: "start", plan: "the-camp-0001", player: "kira" };
    const pays = { "story start": { gives: "earned" as const } };
    expect(await refusal(gm, "story", start, under({ forSelf: "everyone", askedGifts: "never" }, pays), undefined, false, asked("kira"))).toMatch(/gives nothing because it was asked: .* is refused, and not kept for approval$/);
    expect(await refusal(gm, "story", start, under({ forSelf: "everyone", askedGifts: "yes", agentGives: "earned" }, pays), undefined, false, asked("kira"))).toBeUndefined();
    expect(await refusal(gm, "story", start, under({ forSelf: "everyone", askedGifts: "never" }), undefined, false, asked("kira"))).toBeUndefined();
  });

  it("an actor acts on the character its scene was placed for, an actor no scene placed is refused, and a reaction that attacks whoever comes near is never loaded", async () => {
    const mine = { "actor attack": { for: "kira", story: "st-pell" }, "actor say": { for: "kira", story: "st-pell" } };
    // no target: the character it was staged for; testa asking for kira's actor touches another player
    expect(await refusal(gm, "actor", { actor: "501", do: "attack" }, under({ forSelf: "everyone", forOthers: "nobody" }, mine), undefined, false, asked("testa"))).toMatch(/^this turn was started by testa, and it acts on testa only: actor for kira touches another player/);
    expect(await refusal(gm, "actor", { actor: "501", do: "attack" }, under({ forSelf: "nobody", forOthers: "nobody" }, mine), undefined, false, asked("kira"))).toBeUndefined();
    expect(await refusal(gm, "actor", { actor: "501", do: "say", text: "x" }, under({ forOthers: "nobody" }, mine), undefined, false, game("testa"))).toMatch(/it acts on testa only, and actor for kira is refused/);
    // an actor the server did not place: who it acts on is not known
    const stray = { "actor attack": { unknown: "actor 777 was not placed by a scene of this server, so whom it acts on is not known" } };
    expect(await refusal(gm, "actor", { actor: "777", do: "attack", target: "kira" }, under({ forSelf: "everyone", forOthers: "everyone" }, stray), undefined, false, asked("kira"))).toBe(
      "actor 777 was not placed by a scene of this server, so whom it acts on is not known: who it acts on cannot be held, so it is refused, and not kept for approval",
    );
    // the reaction that would fight whoever walks by: refused for every role but the developer, in a turn or not
    const near = { actor: "501", do: "react", when: "near", then: "attack", text: "Die!" };
    for (const of of [asked("kira"), game("kira"), undefined]) expect(await refusal(gm, "actor", near, under({ forSelf: "everyone" }, mine), undefined, false, of)).toMatch(/^a reaction that attacks whoever comes near fights any player who walks by/);
    expect(await refusal(gm, "actor", { ...near, when: "attacked" }, under({ forSelf: "everyone" }, { "actor react": { for: "kira" } }), undefined, false, asked("kira"))).toBeUndefined();
    expect(await refusal(DEVELOPER, "actor", near, under({}))).toBeUndefined();
  });

  it("a chronicle advanced or abandoned directly is a request, and an advance gives: held by the switches in either turn", async () => {
    const advance = { player: "kira", action: "advance", chronicle: "700", task: 1 };
    const abandon = { player: "kira", action: "abandon", chronicle: "700" };
    expect(classOf(BOOK, "chronicle", advance)).toBe("request");
    expect(classOf(BOOK, "chronicle", abandon)).toBe("request");
    for (const args of [advance, abandon]) {
      expect(await refusal(gm, "chronicle", args, under({ forSelf: "nobody" }), undefined, false, asked("kira"))).toMatch(new RegExp(`^chronicle action=${args.action} for kira is a request for themselves, and the rule "What a player may ask for themselves" \\(Nobody\\)`));
      expect(await refusal(gm, "chronicle", args, under({ forSelf: "everyone" }), undefined, false, game("kira"))).toMatch(new RegExp(`^chronicle action=${args.action} is a request a player makes for a character, and this turn was started by the game about kira`));
      expect(await refusal(gm, "chronicle", args, under({ forSelf: "everyone" }), undefined, false, asked("kira"))).toBeUndefined();
    }
    // an advance may complete the quest, and its completion pays: a gift
    expect(await refusal(gm, "chronicle", advance, under({ forSelf: "everyone", askedGifts: "never" }), undefined, false, asked("kira"))).toMatch(/gives nothing because it was asked/);
    expect(await refusal(gm, "chronicle", abandon, under({ forSelf: "everyone", askedGifts: "never" }), undefined, false, asked("kira"))).toBeUndefined();
    // writing one is still story work, read is a read
    expect(classOf(BOOK, "chronicle", { action: "create" })).toBe("story");
    expect(classOf(BOOK, "chronicle", { action: "status" })).toBe("read");
  });
});

describe("the story tools after the review of #548: the target the service reads, and what a restage can do (#543)", () => {
  const gm = role("gamemaster");
  type Facts = Record<string, { for?: string; story?: string; existing?: boolean; request?: boolean; gives?: boolean | "earned"; stages?: boolean } | undefined>;
  const under = (switches: Partial<typeof OFFICIAL>, facts: Facts = {}, woke?: string) => ({
    testCharacters: () => ["Testa"],
    rules: async () => ({ ruleset: "custom" as const, switches: { ...OFFICIAL, askedGifts: "yes" as const, agentGives: "anything" as const, ...switches }, from: "saved" as const }),
    callFacts: async (tool: string, args: Record<string, unknown>) => facts[`${tool} ${String(args.action ?? args.do ?? "")}`],
    turnStory: async (n: number) => (n === 7 ? woke : undefined),
  });
  const running = { "story close": { for: "kira", story: "st-pell", existing: true }, "story restage": { for: "kira", story: "st-pell", existing: true }, "actor say": { for: "kira", story: "st-pell", existing: true } };

  it("S1: a key that no turn binds closes, restages or directs nobody's running story or actor by itself: a person decides", async () => {
    const rules = under({ forSelf: "everyone", forOthers: "everyone" }, running);
    for (const [tool, args] of [["story", { action: "close", story: "st-pell", text: "x" }], ["story", { action: "restage", story: "st-pell" }], ["actor", { actor: "501", do: "say", text: "x" }]] as const) {
      await expect(refusal(gm, tool, args, rules)).rejects.toThrow(/^this needs a person's approval: .* acts on kira \(story st-pell\), and it came from outside a turn/);
      // with a person behind it (the operator, an approval), and in a turn for kira, it is decided as before
      expect(await refusal(gm, tool, args, rules, undefined, false, undefined, "operator")).toBeUndefined();
      expect(await refusal(gm, tool, args, rules, undefined, false, { asker: "kira", asked: true })).toBeUndefined();
    }
    // a story's notebook that no run holds is not held so; and the narrator, who keeps only notes, is refused by the tool itself
    expect(await refusal(gm, "story", { action: "close", story: "st-notes", text: "x" }, under({}, { "story close": { for: "kira", story: "st-notes" } }))).toBeUndefined();
    expect(await refusal(role("narrator"), "story", { action: "close", story: "st-pell", text: "x" }, rules)).toBeUndefined();
  });

  it("S6: a quest written with a reward to choose and no fixed reward is a gift", async () => {
    const choose = { player: "kira", action: "create", title: "x", text: "x", tasks: [], rewards: [], choose: [{ label: "A", kind: "credits", count: 100 }] };
    expect(BOOK.gives?.("chronicle", choose)).toBe("earned");
    expect(await refusal(gm, "chronicle", choose, under({ askedGifts: "never" }), undefined, false, { asker: "kira", asked: true })).toMatch(/gives nothing because it was asked/);
  });

  it("S6: a restage that can complete a task is held as an advance is: a request, and a gift", async () => {
    const restage = { action: "restage", story: "st-pell" };
    const completes = { "story restage": { for: "kira", story: "st-pell", existing: true, request: true, gives: true } };
    // a turn the game started for that very story: nobody asked, so it is refused
    expect(await refusal(gm, "story", restage, under({ forSelf: "everyone" }, completes, "st-pell"), undefined, false, { asker: "kira", asked: false, turn: 7 })).toMatch(/^story action=restage is a request a player makes for a character, and this turn was started by the game about kira/);
    // a player's turn: by who may ask for themselves, and by what may be given because it was asked
    expect(await refusal(gm, "story", restage, under({ forSelf: "nobody" }, completes), undefined, false, { asker: "kira", asked: true })).toMatch(/^story action=restage for kira is a request for themselves/);
    expect(await refusal(gm, "story", restage, under({ forSelf: "everyone", askedGifts: "never" }, completes), undefined, false, { asker: "kira", asked: true })).toMatch(/gives nothing because it was asked/);
    expect(await refusal(gm, "story", restage, under({ forSelf: "everyone" }, completes), undefined, false, { asker: "kira", asked: true })).toBeUndefined();
    // one that completes nothing is the story's work in the turn its story woke
    expect(await refusal(gm, "story", restage, under({ forSelf: "nobody" }, running, "st-pell"), undefined, false, { asker: "kira", asked: false, turn: 7 })).toBeUndefined();
  });
});

describe("tokens", () => {
  const T = (c: string) => c.repeat(32);

  it("a token under a role's own name opens it, and nothing is said", () => {
    const found = roleTokens((name) => ({ gamemaster: T("g"), support: T("s") })[name]);
    expect(found.tokens.map((t) => [t.role.name, t.token, t.as])).toEqual([["support", T("s"), undefined], ["gamemaster", T("g"), undefined]]);
    expect(found.notes).toEqual([]);
    expect(roleTokens(() => undefined)).toEqual({ tokens: [], notes: [] });
  });

  it("a token under an old name opens the role that replaced it, and the log says what to rename", () => {
    const found = roleTokens((name) => ({ director: T("d"), stage: T("s"), companion: T("c"), author: T("a") })[name]);
    expect(found.tokens.map((t) => [t.role.name, t.as])).toEqual([
      ["gamemaster", "SWG_MCP_TOKEN_DIRECTOR"],
      ["gamemaster", "SWG_MCP_TOKEN_STAGE"],
      ["author", undefined],
      ["narrator", "SWG_MCP_TOKEN_COMPANION"],
    ]);
    expect(found.notes).toHaveLength(3);
    expect(found.notes[0]).toMatch(/^SWG_MCP_TOKEN_DIRECTOR is an old name: its token now opens the gamemaster role .* Rename it to SWG_MCP_TOKEN_GAMEMASTER; the old name stops working in the release after this one\.$/);
    // the developer has no token of its own besides the main one
    expect(roleTokens((name) => (name === "developer" || name === "gm" ? T("x") : undefined)).tokens).toEqual([]);
  });

  it("an agent that still connects with the director's or the companion's token gets the new role's tools", async () => {
    const MAIN = T("m");
    const found = roleTokens((name) => ({ director: T("d"), companion: T("c") })[name]);
    const http = await serveHttp(base, { port: 0, host: "127.0.0.1", token: MAIN, roles: found.tokens.map((t) => ({ name: t.role.name, token: t.token, options: roleOptions(base, t.role) })) });
    closers.push(() => new Promise((r) => http.close(r)));
    const connect = async (token: string) => {
      const client = new Client({ name: "test-client", version: "0.0.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
      closers.push(() => client.close());
      return client;
    };
    const names = async (token: string) => (await (await connect(token)).listTools()).tools.map((t) => t.name).sort();
    expect(await names(T("d"))).toEqual(toolsOf("gamemaster").sort());
    expect(await names(T("c"))).toEqual(toolsOf("narrator").sort());
    expect(await names(MAIN)).toEqual(base.tools.map((t) => t.name).sort());
    const old = await connect(T("d"));
    expect(old.getInstructions()).toMatch(/^You are connected in the gamemaster role/);
    const denied = await old.callTool({ name: "grant", arguments: { player: "kira", kind: "credits", count: 1 } });
    // the Game Master holds grant since #510, for the player who asked in game: never from outside a turn, whatever its key
    expect((denied.content as Array<{ text: string }>)[0]?.text).toBe("error: grant is a request a player makes for a character, and the gamemaster role makes one only for the player who asked in game, in a turn their tell started: this call came from outside one, and nothing was done");
  });
});

describe("a rehearsal's roles (#334)", () => {
  const ctx = { testCharacters: () => ["kira"] };
  it("is started by a person or the Developer key, and steered by the Game Master for the one who asked", async () => {
    const start = { action: "rehearse", plan: "what-pell-owes-a1b2", player: "kira" };
    expect(await refusal(role("gamemaster"), "story", start, ctx)).toBe("a rehearsal is started by a person, from a story's page of the web application: no agent starts one");
    expect(await refusal(role("developer"), "story", start, ctx)).toBeUndefined();
    const steer = { action: "rehearsal", player: "kira", move: "again" };
    // the Game Master steers it (#510, the Sandbox's before): in a turn, for the one who asked, as the Rules let them ask for themselves
    expect(await refusal(role("gamemaster"), "story", steer, ctx, undefined, false, "kira")).toBeUndefined();
    expect(await refusal(role("gamemaster"), "story", { ...steer, player: "tobin" }, ctx, undefined, false, "kira")).toContain("touches another player");
    expect(await refusal(role("gamemaster"), "story", steer, ctx)).toContain("makes one only for the player who asked in game");
    const nobody = { ...ctx, rules: async () => ({ ruleset: "official" as const, switches: { ...OFFICIAL }, from: "saved" as const }) };
    expect(await refusal(role("gamemaster"), "story", steer, nobody, undefined, false, "kira")).toBe('story action=rehearsal for kira is a request for themselves, and the rule "What a player may ask for themselves" (Nobody) of this server\'s ruleset (Official) lets nobody ask for it. It is refused, and not kept for approval');
    expect(await refusal(role("support"), "story", steer, ctx)).toBe("a rehearsal is steered by the person on its page, or in game by the Game master for the one who asked");
  });

  it("reads who is near from the game's situation report", () => {
    expect(nearbyPlayers("WHERE\nplanet: naboo\nNEARBY (within 32 m)\nplayer: Tobin, Smuggler 20, neutral, 9 m\nplayer: mira, Medic 4, rebel, 30 m\nnpc: a guard\n")).toEqual(["tobin", "mira"]);
    expect(nearbyPlayers("WHERE\nNEARBY (within 32 m)\r\nplayers: none\r\n")).toEqual([]);
    expect(nearbyPlayers("WHERE\nplanet: naboo")).toBeUndefined();
  });
});

// Bridge 10's tools under each ruleset (#542, #540): an effect is played by the game to every player in range, so one
// played at a player and one played at a place both touch everyone (the class world: held in a player's turn by the rule
// for everyone, and, at another player, by the rule for another player too); a turn the game started acts on its own
// player only, as for every world tool; the list of effects and handback only read.
describe("bridge 10's effect and handback under each ruleset", () => {
  const gm = role("gamemaster");
  const fireworks = { name: "st_ie_fireworks_red" };
  const under = (preset: keyof typeof PRESETS) => ({
    testCharacters: () => ["Testa"],
    rules: async () => ({ ruleset: preset, switches: { ...PRESETS[preset] }, from: "saved" as const }),
    // mira is an admin of the game: on the team
    team: async (player: string) => player === "mira",
  });
  const decide = async (preset: keyof typeof PRESETS, tool: string, args: Record<string, unknown>, asker?: string | { asker: string; asked: boolean; turn: number }) => (await refusal(gm, tool, args, under(preset), undefined, false, asker)) ?? "allowed";

  it("the list of effects and what the bridge left are reads, under every ruleset, in a turn or not", async () => {
    for (const preset of ["official", "personal", "testing"] as const) {
      expect(await decide(preset, "effect", { action: "list" }, "kira")).toBe("allowed");
      expect(await decide(preset, "effect", {}, "kira")).toBe("allowed");
      expect(await decide(preset, "handback", { player: "tobin" }, "kira")).toBe("allowed");
      expect(await decide(preset, "handback", {})).toBe("allowed");
      expect(changesSomething("handback", { player: "tobin" })).toBe(false);
      expect(changesSomething("effect", { action: "list" })).toBe(false);
      expect(changesSomething("effect", { ...fireworks, player: "kira" })).toBe(true);
    }
  });

  it("an effect at the player who asked touches everyone near them: held by the rule for everyone in their turn, as one at a place", async () => {
    const own = { ...fireworks, player: "kira" };
    for (const preset of ["official", "testing"] as const) {
      expect(await decide(preset, "effect", own, "kira")).toMatch(/^effect touches everyone, and the rule "What a player may ask that touches everyone" \(The team\) of this server's ruleset \((Official|Testing)\) lets the team alone ask for it, and kira is not on the team/);
      // a member of the team at herself
      expect(await decide(preset, "effect", { ...fireworks, player: "mira" }, "mira")).toBe("allowed");
    }
    expect(await decide("personal", "effect", own, "kira")).toBe("allowed");
  });

  it("each caller under each ruleset: a player's turn, a turn the game started, and no turn (a person, the clock)", async () => {
    const at = { kira: { ...fireworks, player: "kira" }, tobin: { ...fireworks, player: "tobin" }, place: { ...fireworks, planet: "naboo", x: -4890, z: 4100 } };
    const game = { asker: "kira", asked: false, turn: 7 };
    const word = (out: string) => (out === "allowed" ? "allowed" : out.startsWith("effect touches everyone") ? "everyone" : / touches another player/.test(out) ? "another" : /started by the game about kira/.test(out) ? "game" : out);
    const table: Record<string, string> = {};
    for (const preset of ["official", "personal", "testing"] as const)
      for (const [where, args] of Object.entries(at))
        for (const [who, turn] of [["kira", "kira"], ["mira", "mira"], ["game", game], ["none", undefined]] as const) table[`${preset} ${where} ${who}`] = word(await decide(preset, "effect", args, turn));
    expect(table).toEqual({
      // Official: everyone and another player held for the team and nobody; the game's own turn acts on its player only
      "official kira kira": "everyone", "official kira mira": "another", "official kira game": "allowed", "official kira none": "allowed",
      "official tobin kira": "another", "official tobin mira": "another", "official tobin game": "game", "official tobin none": "allowed",
      "official place kira": "everyone", "official place mira": "allowed", "official place game": "allowed", "official place none": "allowed",
      // Personal: everyone may ask for both
      "personal kira kira": "allowed", "personal kira mira": "allowed", "personal kira game": "allowed", "personal kira none": "allowed",
      "personal tobin kira": "allowed", "personal tobin mira": "allowed", "personal tobin game": "game", "personal tobin none": "allowed",
      "personal place kira": "allowed", "personal place mira": "allowed", "personal place game": "allowed", "personal place none": "allowed",
      // Testing: the team for both
      "testing kira kira": "everyone", "testing kira mira": "allowed", "testing kira game": "allowed", "testing kira none": "allowed",
      "testing tobin kira": "another", "testing tobin mira": "allowed", "testing tobin game": "game", "testing tobin none": "allowed",
      "testing place kira": "everyone", "testing place mira": "allowed", "testing place game": "allowed", "testing place none": "allowed",
    });
  });

  it("an effect at another player is held by the rule for another player: Official nobody, Testing the team, Personal everyone", async () => {
    const other = { ...fireworks, player: "tobin" };
    expect(await decide("official", "effect", other, "kira")).toBe(
      'this turn was started by kira, and it acts on kira only: effect for tobin touches another player, and the rule "What a player may ask that touches another player" (Nobody) of this server\'s ruleset (Official) lets nobody ask for it. It is refused, and not kept for approval',
    );
    expect(await decide("testing", "effect", other, "kira")).toMatch(/\(The team\) of this server's ruleset \(Testing\) lets the team alone ask for it, and kira is not on the team\. It is refused/);
    expect(await decide("personal", "effect", other, "kira")).toBe("allowed");
  });

  it("an effect at a place is held by the rule for everyone: the team alone under Official and Testing, everyone under Personal; a person's or the clock's call is no request", async () => {
    const place = { ...fireworks, planet: "naboo", x: -4890, z: 4100 };
    for (const preset of ["official", "testing"] as const) {
      expect(await decide(preset, "effect", place, "kira")).toMatch(/^effect touches everyone, and the rule "What a player may ask that touches everyone" \(The team\) of this server's ruleset \((Official|Testing)\) lets the team alone ask for it, and kira is not on the team/);
      expect(await decide(preset, "effect", place, "mira")).toBe("allowed");
    }
    expect(await decide("personal", "effect", place, "kira")).toBe("allowed");
    for (const preset of ["official", "personal", "testing"] as const) expect(await decide(preset, "effect", place)).toBe("allowed");
  });

  it("Support plays no effect outside a ticket's plan, and QA only at a test character", async () => {
    expect(await refusal(role("support"), "effect", { ...fireworks, player: "kira" }, under("personal"))).toMatch(/^the support role changes the game only through a ticket/);
    expect(await refusal(role("qa"), "effect", { ...fireworks, player: "kira" }, under("personal"))).toMatch(/^the qa role changes test characters only: kira is not on the test list/);
    expect(await refusal(role("qa"), "effect", { ...fireworks, player: "testa" }, under("personal"))).toBeUndefined();
  });
});
