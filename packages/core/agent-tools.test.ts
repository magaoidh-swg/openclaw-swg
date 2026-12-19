// A person's choice of an agent's tools (#427), on a made-up server with no game: the rules (agent-tools.ts), the
// store's side of them (agent-tools-now.ts), and the guard itself (`roleView` in roles.ts): a tool that is switched
// off is not offered, and a call to it is refused before the approval policy, also for a client with an old list
// and for a call parked before the change. Each driver's own roles are tested against its made-up game.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ABOUT_MAX, aboutLine, AgentToolsProblem, countWords, groupOf, mustStay, namesHeld, planTools, rowNames, switchedOffRefusal, TOOL_GROUPS, TOOLS_UNREAD_REFUSAL, toolsLine, toolsMode, toolsOff, toolsOffKey } from "./agent-tools.ts";
import { agentToolsPlan, agentToolsView, narrowed, saveAgentTools, toolsHeldOff, toolsOffNow } from "./agent-tools-now.ts";
import { MCP_PATH, offeredNow, runTool, serveHttp, type McpOptions } from "./mcp.ts";
import { withModeApprovals } from "./mode-approvals.ts";
import { roleContext } from "./modes.ts";
import { roleView, type Role, type RoleBook } from "./roles.ts";
import { OFFICIAL } from "./ruleset.ts";
import { CUSTOM_BASE } from "./ruleset.fixture.ts";
import { sharedStore } from "./store.ts";
import { textResult, type ToolDefinition } from "./tool.ts";

const ran: string[] = [];
const tool = (name: string, description = `What ${name} does.\nMore about ${name}.`): ToolDefinition => ({
  name,
  description,
  parameters: { type: "object", properties: {} },
  execute: async () => {
    ran.push(name);
    return textResult(`${name} ran`);
  },
});
const TOOLS = ["look", "ticket", "tell", "grant", "heal", "scene", "code"].map((n) => tool(n));
const WORDS = TOOLS.map((t) => ({ name: t.name, description: t.description }));

const ROLE = { summary: "A made-up role.", purpose: "For the tests.", reads: "data", limits: [{ kind: "bound", text: "A limit." }], policy: "risky", acts: "anyone", actsText: "Anyone.", prompt: "You are a made-up agent." } as const;
const DEVELOPER: Role = { ...ROLE, name: "developer", title: "Developer", tools: "all", policy: "none" };
const GAMEMASTER: Role = { ...ROLE, name: "gamemaster", title: "Game master", tools: ["look", "tell", "grant", "scene"] };
const SUPPORT: Role = { ...ROLE, name: "support", title: "Support", tools: ["look", "ticket", "tell", "grant", "heal"], free: ["tell"], changes: "ticket", policy: "all" };
const NARRATOR: Role = { ...ROLE, name: "narrator", title: "Narrator", tools: ["look", "tell"], folded: "gamemaster" };
const REVIEWER: Role = { ...ROLE, name: "reviewer", title: "Reviewer", tools: ["look"] };
const BOOK: RoleBook = {
  modes: [DEVELOPER, GAMEMASTER, SUPPORT, NARRATOR, REVIEWER],
  changes: (name) => name !== "look",
  gives: (name) => name === "grant",
  group: (name) => (({ tell: "messages", scene: "world", ticket: "tickets", heal: "characters" }) as const)[name as "tell"],
};

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  ran.length = 0;
  for (const close of closers.splice(0)) await close();
});

/** A server with a store of its own, under Custom with every switch as before rulesets unless `more` says otherwise. */
async function server(more: Record<string, unknown> = {}) {
  const settings = { approvalPolicy: {}, approvalHours: {}, testCharacters: [], protectedCharacters: [], ruleset: "custom" as const, rules: CUSTOM_BASE, ...more };
  const store = await sharedStore({}, settings);
  closers.push(() => store.close());
  const base: McpOptions = { name: "made-up", version: "0.0.0", instructions: "The rules of the game.", role: "developer", tools: TOOLS };
  const { options, approvals } = withModeApprovals(BOOK, base, settings);
  const view = (role: Role) => roleView(BOOK, options, role, roleContext(settings));
  const off = (mode: string, names: unknown) => store.setSetting(toolsOffKey(mode), typeof names === "string" ? names : JSON.stringify(names), "operator", "2026-12-18T10:00:00.000Z");
  let n = 0;
  const call = (role: Role, name: string, args: Record<string, unknown> = {}) => runTool(view(role), name, args, { id: `c${++n}`, client: "agent" });
  return { settings, store, options, approvals, view, off, call };
}

describe("the rules of an agent's tools", () => {
  it("a row lists what is taken away: a name the role does not hold, or one that must stay, is ignored", () => {
    expect(toolsOffKey("support")).toBe("agent.tools.off.support");
    expect(rowNames('["grant","heal","grant",7,""]')).toEqual(["grant", "heal"]);
    for (const bad of [undefined, "", "grant", '{"grant":true}', "[", "null"]) expect(rowNames(bad)).toEqual([]);
    // in the order of the role's own list; `code` is not Support's, `ticket` and `tell` must stay
    expect(toolsOff(SUPPORT, ["heal", "code", "ticket", "tell", "grant"])).toEqual(["grant", "heal"]);
    expect(toolsOff(GAMEMASTER, [])).toEqual([]);
    // a role that holds every tool is not offered the choice
    expect(toolsOff(DEVELOPER, ["grant"])).toEqual([]);
  });

  it("what must stay is decided in code, with why: the ticket of a role that works through tickets, and a role's own words", () => {
    expect(mustStay(SUPPORT)).toEqual({
      ticket: "It changes the game only through a ticket: without this tool it can fix nothing.",
      tell: "Its own words to a player: without this tool it cannot write to the player it is helping.",
    });
    expect(mustStay(GAMEMASTER)).toEqual({});
  });

  it("the rows are held under Custom only, and kept under every other profile", () => {
    const saved = { [toolsOffKey("support")]: { value: '["grant"]', by: "operator", updated: "2026-12-18T10:00:00.000Z" } };
    expect(namesHeld(saved, { ruleset: "custom" }, "support")).toEqual(["grant"]);
    expect(namesHeld(saved, { ruleset: "custom" }, "gamemaster")).toEqual([]);
    for (const ruleset of ["official", "personal", "testing"] as const) expect(namesHeld(saved, { ruleset }, "support")).toEqual([]);
    // no profile chosen anywhere is Official
    expect(namesHeld(saved, {}, "support")).toEqual([]);
    // a person's saved profile stands over the configuration's
    const official = { ...saved, ruleset: { value: "official", by: "operator", updated: "2026-12-18T11:00:00.000Z" } };
    expect(namesHeld(official, { ruleset: "custom" }, "support")).toEqual([]);
  });

  it("a change is checked against the role: nothing outside it, nothing that must stay, and what it writes", () => {
    const plan = planTools(SUPPORT, [], { off: ["heal", "grant"] });
    expect(plan).toEqual({ mode: "support", off: ["grant", "heal"], write: '["grant","heal"]', switchedOn: [], switchedOff: ["grant", "heal"] });
    // switching one back on is what loosens; a name the row held that the role lost is dropped from what is written
    expect(planTools(SUPPORT, ["grant", "heal", "gone"], { on: ["grant"] })).toEqual({ mode: "support", off: ["heal"], write: '["heal"]', switchedOn: ["grant"], switchedOff: [] });
    // the last one back on takes the row away
    expect(planTools(SUPPORT, ["heal"], { on: ["heal"] })).toMatchObject({ off: [], write: undefined, switchedOn: ["heal"] });
    expect(planTools(SUPPORT, ["heal"], { on: ["heal"], off: ["grant"] })).toMatchObject({ off: ["grant"], switchedOn: ["heal"], switchedOff: ["grant"] });

    const refused = (role: Role, listed: string[], change: unknown) => {
      try {
        planTools(role, listed, change as { on?: unknown; off?: unknown });
      } catch (e) {
        expect(e).toBeInstanceOf(AgentToolsProblem);
        return (e as AgentToolsProblem).message;
      }
      return "saved";
    };
    // a tool outside the role is never given, and there is nothing of it to switch off
    expect(refused(SUPPORT, [], { on: ["code"] })).toBe("code is not among the tools of Support: a tool outside an agent's role is never given here, and there is nothing of it to switch off. Its tools are look, ticket, tell, grant, heal.");
    expect(refused(SUPPORT, [], { off: ["code", "scene"] })).toMatch(/^code, scene are not among the tools of Support/);
    expect(refused(SUPPORT, [], { off: ["ticket"] })).toBe("ticket cannot be switched off for Support. It changes the game only through a ticket: without this tool it can fix nothing.");
    expect(refused(SUPPORT, [], { off: ["tell"] })).toMatch(/^tell cannot be switched off for Support\. Its own words to a player/);
    expect(refused(SUPPORT, [], { on: ["grant"], off: ["grant"] })).toBe("grant cannot be switched on and off in one change.");
    expect(refused(SUPPORT, ["grant"], { off: ["grant"] })).toBe("Nothing to change: the tools named are as asked already.");
    expect(refused(SUPPORT, [], {})).toBe("Nothing to change: name the tools to switch on or off.");
    expect(refused(SUPPORT, [], { off: "grant" })).toBe('off is a list of tool names, such as ["grant"].');
    expect(refused(SUPPORT, [], { on: [7] })).toBe('on is a list of tool names, such as ["grant"].');
    expect(refused(DEVELOPER, [], { off: ["grant"] })).toMatch(/^Developer holds every tool of this server, so its tools are not chosen one by one/);
  });

  it("a tool's heading comes from what the service knows of it: a gift, what the driver says, a read, and Other for nothing said", () => {
    expect(Object.fromEntries(["grant", "tell", "scene", "ticket", "heal", "look", "code"].map((n) => [n, groupOf(BOOK, n)]))).toEqual({ grant: "gifts", tell: "messages", scene: "world", ticket: "tickets", heal: "characters", look: "reads", code: "other" });
    expect(TOOL_GROUPS.map((g) => g.id)).toEqual(["reads", "messages", "gifts", "characters", "world", "stories", "tickets", "writing", "code", "other"]);
  });

  it("the words of a count and of a change", () => {
    expect(countWords(16, 2)).toBe("14 of 16 tools");
    expect(countWords(1, 0)).toBe("1 of 1 tool");
    expect(toolsLine("Support", { switchedOff: ["grant"], switchedOn: ["heal"] }, 5, 1)).toBe("Support: switched off grant; switched on heal. It has 4 of 5 tools");
  });

  it("one line about a tool: the first sentence of its description, without Read-only, cut at a word when long", () => {
    expect(aboutLine("Read-only. Recent log lines.")).toBe("Recent log lines.");
    expect(aboutLine("Make one actor of a scene do one thing. Actions (do):\n- say: a line")).toBe("Make one actor of a scene do one thing.");
    expect(aboutLine("Spawn 1-6 actors next to a character: NPCs you direct, e.g. guards. They report what happens.")).toBe("Spawn 1-6 actors next to a character: NPCs you direct, e.g. guards.");
    expect(aboutLine("No full stop here")).toBe("No full stop here");
    // a line that leads into a list ends where its last whole sentence does
    expect(aboutLine("Show one online character text you wrote. how:\n- say")).toBe("Show one online character text you wrote.");
    expect(aboutLine("What a storyteller needs to know, in one call:\n- who")).toBe("What a storyteller needs to know, in one call.");
    expect(aboutLine("")).toBe("");
    const long = aboutLine(`heal (wounds and damage), revive (from incapacitation or death), warp (to scene x y z; y is height, default 0), ${"clearbuffs, ".repeat(20)}and more.`);
    expect(long.length).toBeLessThanOrEqual(ABOUT_MAX + 1);
    expect(long).toMatch(/[a-z)]…$/);
  });

  it("the words-only part of a mode follows that mode's row", () => {
    expect(toolsMode(NARRATOR)).toBe("gamemaster");
    expect(toolsMode(SUPPORT)).toBe("support");
  });
});

describe("a tool that is switched off, in the service", () => {
  it("is not offered: it is in neither the tools a client lists nor the words about them, and the role's own list is untouched", async () => {
    const { view, off } = await server();
    const before = await offeredNow(view(GAMEMASTER));
    expect(before.tools.map((t) => t.name)).toEqual(["look", "tell", "grant", "scene"]);
    expect(before.instructions).toContain("Your tools are look, tell, grant, scene. Other tools");
    await off("gamemaster", ["grant", "code"]);
    // read for every request: the same view, with no restart
    const now = await offeredNow(view(GAMEMASTER));
    expect(now.tools.map((t) => t.name)).toEqual(["look", "tell", "scene"]);
    expect(now.instructions).toContain("Your tools are look, tell, scene. Other tools named in the rules and guides below belong to other roles, or are switched off on this server, and do not exist for you: do not try to call them; say that it is not yours to do here.");
    expect(now.instructions).not.toMatch(/\bgrant\b/);
    expect(now.instructions).toContain("The rules of the game.");
    // the view still holds the role's whole list: a call to the tool reaches the guard
    expect(view(GAMEMASTER).tools.map((t) => t.name)).toEqual(["look", "tell", "grant", "scene"]);
    // another agent's row is another agent's
    expect((await offeredNow(view(SUPPORT))).tools.map((t) => t.name)).toEqual(["look", "ticket", "tell", "grant", "heal"]);
    // the developer holds every tool, whatever a row says
    await off("developer", ["grant"]);
    expect((await offeredNow(view(DEVELOPER))).tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
  });

  it("is refused when called, with a sentence, before the approval policy: nothing runs and nothing is parked", async () => {
    const { call, off, store } = await server({ approvalPolicy: { gamemaster: "all" } });
    await off("gamemaster", ["grant"]);
    const refused = await call(GAMEMASTER, "grant", { player: "kira" });
    expect(refused.text).toBe("error: the tool grant is switched off for this agent on this server (Rules). Nothing was done, and it is not kept for approval");
    expect(refused.text).toBe(`error: ${switchedOffRefusal("grant")}`);
    expect(refused.isError).toBe(true);
    expect(ran).toEqual([]);
    expect(await store.approvals({})).toEqual([]);
    // a tool that is on goes the usual way: under "every change waits" it is parked
    expect((await call(GAMEMASTER, "scene")).text).toMatch(/waiting for approval \d+/);
    expect((await call(GAMEMASTER, "look")).text).toBe("look ran");
    // a tool the role never had is unknown, as before
    expect((await call(GAMEMASTER, "code")).text).toBe("error: unknown tool code");
  });

  it("a call parked before the change is refused when a person approves it after", async () => {
    const { call, off, approvals, store } = await server({ approvalPolicy: { gamemaster: "all" } });
    const parked = await call(GAMEMASTER, "grant", { player: "kira" });
    const id = Number(/waiting for approval (\d+)/.exec(parked.text)?.[1]);
    expect(id).toBeGreaterThan(0);
    await off("gamemaster", ["grant"]);
    const decided = await approvals.approve(id, "operator");
    expect(decided.state).toBe("failed");
    expect(decided.result).toContain("the tool grant is switched off for this agent on this server (Rules)");
    expect(ran).toEqual([]);
    // switched back on, a new call parks and runs when approved
    await store.setSetting(toolsOffKey("gamemaster"), undefined, "operator", "2026-12-18T10:05:00.000Z");
    const again = Number(/waiting for approval (\d+)/.exec((await call(GAMEMASTER, "grant", { player: "kira" })).text)?.[1]);
    expect((await approvals.approve(again, "operator")).state).toBe("done");
    expect(ran).toEqual(["grant"]);
  });

  it("is held under Custom only: under any other profile the row is kept and not read", async () => {
    const { call, off, store, view } = await server({ ruleset: "testing", rules: undefined });
    await off("gamemaster", ["scene"]);
    expect((await offeredNow(view(GAMEMASTER))).tools.map((t) => t.name)).toContain("scene");
    expect((await call(GAMEMASTER, "scene")).text).toBe("scene ran");
    // a person chooses Custom: the row is there, and holds from the next call
    await store.setSetting("ruleset", "custom", "operator", "2026-12-18T10:05:00.000Z");
    expect((await offeredNow(view(GAMEMASTER))).tools.map((t) => t.name)).not.toContain("scene");
    expect((await call(GAMEMASTER, "scene")).text).toMatch(/^error: the tool scene is switched off/);
    expect((await store.settings())[toolsOffKey("gamemaster")]?.value).toBe('["scene"]');
  });

  it("the words-only part of the Game Master loses what the Game Master lost, and what must stay stays whatever a row says", async () => {
    const { call, off, view } = await server();
    await off("gamemaster", ["tell"]);
    expect((await offeredNow(view(NARRATOR))).tools.map((t) => t.name)).toEqual(["look"]);
    expect((await call(NARRATOR, "tell")).text).toMatch(/^error: the tool tell is switched off/);
    // Support's ticket and its own words, written into the row by hand: ignored
    await off("support", ["ticket", "tell", "heal"]);
    expect((await offeredNow(view(SUPPORT))).tools.map((t) => t.name)).toEqual(["look", "ticket", "tell", "grant"]);
    expect((await call(SUPPORT, "tell")).text).toBe("tell ran");
  });

  it("when the choices cannot be read, nothing runs on a guess: every call of the role is refused, and the whole list is told", async () => {
    const base: McpOptions = { name: "made-up", version: "0.0.0", instructions: "", role: "developer", tools: TOOLS };
    const view = roleView(BOOK, base, GAMEMASTER, {
      testCharacters: () => [],
      toolsOff: () => {
        throw new Error("the store does not answer");
      },
    });
    const refused = await runTool(view, "look", {}, { id: "1", client: "agent" });
    expect(refused.text).toBe(`error: ${TOOLS_UNREAD_REFUSAL}`);
    expect(ran).toEqual([]);
    expect((await offeredNow(view)).tools.map((t) => t.name)).toEqual(["look", "tell", "grant", "scene"]);
    // a server that keeps no choice (no store behind the roles) is as it was
    const plain = roleView(BOOK, base, GAMEMASTER);
    expect(plain.offered && (await plain.offered())).toBeUndefined();
    expect((await runTool(plain, "look", {}, { id: "2", client: "agent" })).text).toBe("look ran");
  });

  it("over HTTP: a client's list is without it from its next request, and a client with an old list is answered the sentence", async () => {
    const { view, off } = await server();
    const TOKEN = "t".repeat(32);
    const KEY = "g".repeat(32);
    const http = await serveHttp(view(DEVELOPER), { port: 0, host: "127.0.0.1", token: TOKEN, roles: [{ name: "gamemaster", token: KEY, options: view(GAMEMASTER) }] });
    closers.push(() => new Promise((r) => http.close(r)));
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers: { authorization: `Bearer ${KEY}` } } }));
    closers.push(() => client.close());
    const text = (r: unknown) => (r as { content: Array<{ text: string }> }).content[0]?.text;
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["look", "tell", "grant", "scene"]);
    await off("gamemaster", ["grant"]);
    // the client that listed before the change still knows the tool: the call is refused, not "unknown tool"
    expect(text(await client.callTool({ name: "grant", arguments: {} }))).toBe(`error: ${switchedOffRefusal("grant")}`);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["look", "tell", "scene"]);
    expect(text(await client.callTool({ name: "scene", arguments: {} }))).toBe("scene ran");
    // a client that connects now is told its tools without it
    const late = new Client({ name: "late-client", version: "0.0.0" });
    await late.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers: { authorization: `Bearer ${KEY}` } } }));
    closers.push(() => late.close());
    expect(late.getInstructions()).toContain("Your tools are look, tell, scene. Other tools");
  });
});

describe("an agent's tools in the store", () => {
  it("lists the agents a page shows whose role names its tools, each tool under the service's heading", async () => {
    const { settings, off } = await server();
    // not the Developer (every tool), not the words-only part of the Game Master, not the reviewer (a button)
    expect(narrowed(BOOK).map((r) => r.name)).toEqual(["gamemaster", "support"]);
    await off("support", ["grant", "gone"]);
    const view = await agentToolsView(BOOK, settings, WORDS);
    expect(view).toMatchObject({ held: true, profile: "Custom", kept: 1 });
    expect(view.groups).toEqual([
      { id: "reads", title: "Reads" },
      { id: "messages", title: "Messages to players" },
      { id: "gifts", title: "Gifts" },
      { id: "characters", title: "Changes to a character" },
      { id: "world", title: "World changes" },
      { id: "tickets", title: "Tickets and notes" },
    ]);
    expect(view.agents.map((a) => [a.mode, a.title, a.total, a.off, a.by])).toEqual([
      ["gamemaster", "Game master", 4, 0, undefined],
      ["support", "Support", 5, 1, "operator"],
    ]);
    const support = view.agents[1]?.tools ?? [];
    expect(support.map((t) => [t.name, t.group, t.on])).toEqual([
      ["look", "reads", true],
      ["ticket", "tickets", true],
      ["tell", "messages", true],
      ["grant", "gifts", false],
      ["heal", "characters", true],
    ]);
    expect(support[0]?.about).toBe("What look does.");
    expect(support.filter((t) => t.locked).map((t) => [t.name, t.locked])).toEqual([
      ["ticket", "It changes the game only through a ticket: without this tool it can fix nothing."],
      ["tell", "Its own words to a player: without this tool it cannot write to the player it is helping."],
    ]);
  });

  it("saves a change as the agent's row with who and when, and one line in the activity log", async () => {
    const { settings, store, view } = await server();
    const saved = await saveAgentTools(BOOK, settings, "support", { off: ["heal", "grant"] }, "operator", "2026-12-18T10:00:00.000Z", WORDS);
    expect(saved.line).toBe("Support: switched off grant, heal. It has 3 of 5 tools");
    expect(saved.view.agents[1]).toMatchObject({ mode: "support", total: 5, off: 2, by: "operator", at: "2026-12-18T10:00:00.000Z" });
    expect((await store.settings())[toolsOffKey("support")]).toMatchObject({ value: '["grant","heal"]', by: "operator" });
    expect(await toolsOffNow(settings, "support")).toEqual(["grant", "heal"]);
    expect(await toolsHeldOff(BOOK, settings)).toEqual([{ title: "Support", tools: ["grant", "heal"] }]);
    // it holds from the agent's next call
    expect((await offeredNow(view(SUPPORT))).tools.map((t) => t.name)).toEqual(["look", "ticket", "tell"]);
    const back = await saveAgentTools(BOOK, settings, "support", { on: ["grant", "heal"] }, "operator", "2026-12-18T10:01:00.000Z", WORDS);
    expect(back.line).toBe("Support: switched on grant, heal. It has 5 of 5 tools");
    expect((await store.settings())[toolsOffKey("support")]).toBeUndefined();
    expect((await store.calls({ tool: "agent_tools" })).map((c) => [c.role, c.client, c.args, c.result, c.isError]).reverse()).toEqual([
      ["operator", "web", '{"agent":"support","off":["grant","heal"]}', "Support: switched off grant, heal. It has 3 of 5 tools", false],
      ["operator", "web", '{"agent":"support","on":["grant","heal"]}', "Support: switched on grant, heal. It has 5 of 5 tools", false],
    ]);
  });

  it("saves nothing for an agent that has no choice, for a tool outside the role, or under a profile other than Custom", async () => {
    const { settings, store } = await server();
    const problem = async (mode: string, change: { on?: unknown; off?: unknown }, s: typeof settings = settings) => {
      try {
        await agentToolsPlan(BOOK, s, mode, change);
      } catch (e) {
        expect(e).toBeInstanceOf(AgentToolsProblem);
        return [(e as AgentToolsProblem).status, (e as AgentToolsProblem).message];
      }
      return [200, "saved"];
    };
    for (const mode of ["developer", "narrator", "reviewer", "nobody"]) expect(await problem(mode, { off: ["look"] })).toEqual([404, `This server has no agent ${mode} whose tools are chosen one by one.`]);
    expect(await problem("support", { on: ["code"] })).toEqual([400, "code is not among the tools of Support: a tool outside an agent's role is never given here, and there is nothing of it to switch off. Its tools are look, ticket, tell, grant, heal."]);
    expect(await problem("support", { off: ["ticket"] })).toMatchObject([400, expect.stringMatching(/^ticket cannot be switched off for Support/)]);
    await expect(saveAgentTools(BOOK, settings, "support", { on: ["code"] }, "operator", "2026-12-18T10:00:00.000Z", WORDS)).rejects.toBeInstanceOf(AgentToolsProblem);
    expect(await store.calls({ tool: "agent_tools" })).toEqual([]);

    // under Official the choice is not offered: the rows are kept, counted, and not held
    const official = await server({ ruleset: "official", rules: OFFICIAL });
    await official.off("support", ["grant"]);
    expect(await problem("support", { off: ["heal"] }, official.settings)).toEqual([400, "An agent's tools are chosen one by one under Custom only: Official gives every agent its whole list. Choose Custom first."]);
    expect(await agentToolsView(BOOK, official.settings, WORDS)).toMatchObject({ held: false, profile: "Official", kept: 1 });
    expect(await toolsHeldOff(BOOK, official.settings)).toEqual([]);
    expect(await toolsOffNow(official.settings, "support")).toEqual([]);
  });
});
