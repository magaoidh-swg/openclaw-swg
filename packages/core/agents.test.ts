// A token for each agent: an agent's token opens its role and nothing else, a withdrawn token is
// refused at once, the log names the agent, the tokens of the configuration are their mode's
// agent's, a token is never kept or given back after it was made; and the agents the product
// defines, each with a switch.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { AGENT_TOKEN_PREFIX, AgentProblem, AGENTS_MAX, createAgents, DEFINED_AGENTS, externalAgents, offText, shownDefinition, tokenHash, type Agents } from "./agents.ts";
import { createApprovals, needsApproval, withdrawnText, type Approvals } from "./approvals.ts";
import { MCP_PATH, runTool, serveHttp, TOKEN_MIN, type McpOptions } from "./mcp.ts";
import { AGENT_ID, openStore, type Store } from "./store.ts";
import { textResult, type ToolDefinition } from "./tool.ts";

// Made-up tokens of the server's configuration. Nothing here is a real one.
const MAIN = "m".repeat(32);
const QA_ENV = "n".repeat(32);

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const text = (r: unknown) => (r as { content: Array<{ text: string }> }).content[0]?.text ?? "";

/** A server with two modes: the developer holds both tools, QA holds `say` alone. */
async function start(storeFile?: string) {
  const store = await openStore(storeFile ? { file: storeFile } : {});
  const written: Array<Promise<void>> = [];
  const given: number[] = [];
  let approvals: Approvals | undefined;
  const say: ToolDefinition = { name: "say", description: "Says a line.", parameters: { type: "object", properties: { text: { type: "string" } } }, execute: (_id, p) => textResult(`said ${String(p.text)}`) };
  const give: ToolDefinition = {
    name: "give",
    description: "Gives credits.",
    parameters: { type: "object", properties: { count: { type: "number" } } },
    execute: (_id, p) => {
      if (Number(p.count) > 100) needsApproval(`${String(p.count)} credits is above the cap of 100`);
      given.push(Number(p.count));
      return textResult(`gave ${String(p.count)}`);
    },
  };
  const developer: McpOptions = {
    name: "test",
    version: "0.0.0",
    instructions: "",
    role: "developer",
    tools: [say, give],
    onCall: (call) => written.push(store.recordCall({ ts: new Date().toISOString(), role: call.role, client: call.client, tool: call.tool, args: JSON.stringify(call.args), result: call.result, isError: call.isError, ms: call.ms, ...(call.agent ? { agent: call.agent.id } : {}) })),
    approvals: { policy: () => "risky", park: (call, reason) => (approvals as Approvals).park(call, reason), ranByPerson: (call, person, reasons, result) => (approvals as Approvals).ranByPerson(call, person, reasons, result) },
  };
  const qa: McpOptions = { ...developer, name: "test [qa]", role: "qa", tools: [say] };
  const views: Record<string, McpOptions> = { developer, qa };
  approvals = createApprovals({
    store: async () => store,
    policy: () => "risky",
    hours: () => 24,
    run: (a, by) => runTool(views[a.role] ?? developer, a.tool, JSON.parse(a.args) as Record<string, unknown>, { id: `approval-${a.id}`, client: a.client, role: a.role, person: by, approval: a.id, ...(a.agent ? { agent: { id: a.agent, name: a.agentName ?? a.agent } } : {}) }),
  });
  let reads = 0;
  const agents: Agents = createAgents({
    store: async () => {
      reads++;
      return store;
    },
    role: (name) => name in views,
  });
  const http = await serveHttp(developer, {
    port: 0,
    host: "127.0.0.1",
    token: MAIN,
    roles: [{ name: "qa", token: QA_ENV, options: qa }],
    agent: async (token) => {
      const agent = await agents.find(token);
      const options = agent ? views[agent.role] : undefined;
      if (agent?.off) return { refused: offText(agent.name) };
      return agent && options ? { agent: { id: agent.id, name: agent.name }, options } : undefined;
    },
    // as the service does: a token of the configuration is its mode's own agent
    roleAgent: async (role) => {
      const agent = await agents.ofMode(role);
      if (!agent) return undefined;
      return agent.off ? { refused: offText(agent.name) } : { agent: { id: agent.id, name: agent.name } };
    },
  });
  closers.push(() => new Promise((r) => http.close(r)));
  closers.push(() => store.close().catch(() => undefined));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const connect = async (token: string) => {
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(base + MCP_PATH), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    closers.push(() => client.close());
    return client;
  };
  const ask = (token: string) => fetch(base + MCP_PATH, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  const status = async (token: string) => (await ask(token)).status;
  const log = async () => {
    await Promise.all(written);
    return store.calls({ limit: 100 });
  };
  return { store, agents, approvals, base, connect, ask, status, log, given, reads: () => reads };
}

describe("a token for each agent", () => {
  it("an agent's token opens its role and nothing else", async () => {
    const { agents, connect } = await start();
    const holocron = await agents.create("Holocron for players", "qa");
    const owner = await agents.create("The owner's own", "developer");
    expect(holocron.agent).toMatchObject({ name: "Holocron for players", role: "qa" });
    expect(holocron.agent.id).toMatch(AGENT_ID);
    expect(holocron.token.startsWith(AGENT_TOKEN_PREFIX)).toBe(true);
    expect(holocron.token.length).toBeGreaterThanOrEqual(TOKEN_MIN);
    expect(holocron.token).not.toBe(owner.token);

    const qa = await connect(holocron.token);
    expect((await qa.listTools()).tools.map((t) => t.name)).toEqual(["say"]);
    expect(text(await qa.callTool({ name: "say", arguments: { text: "hello" } }))).toBe("said hello");
    // a tool of another role does not exist for it, whatever it sends
    const reached = await qa.callTool({ name: "give", arguments: { count: 5 } });
    expect(reached.isError).toBe(true);
    expect(text(reached)).toBe("error: unknown tool give");

    const developer = await connect(owner.token);
    expect((await developer.listTools()).tools.map((t) => t.name)).toEqual(["say", "give"]);
    expect(text(await developer.callTool({ name: "give", arguments: { count: 5 } }))).toBe("gave 5");
  });

  it("a withdrawn token is refused at once, and the other agents keep working", async () => {
    const { agents, connect, status } = await start();
    const one = await agents.create("Support desk", "qa");
    const two = await agents.create("Story teller", "qa");
    expect(await status(one.token)).toBe(200);
    expect(await status(two.token)).toBe(200);
    const kept = await connect(two.token);

    const gone = await agents.withdraw(one.agent.id);
    expect(gone.revoked).toBeTruthy();
    // the very next request, with no restart and no wait
    expect(await status(one.token)).toBe(401);
    await expect(connect(one.token)).rejects.toThrow();
    // the other agent of the same role is not touched, nor is the configuration's token
    expect(await status(two.token)).toBe(200);
    expect(text(await kept.callTool({ name: "say", arguments: { text: "still here" } }))).toBe("said still here");
    expect(await status(QA_ENV)).toBe(200);
    // it stays in the list, so the log can still name it, and it cannot be withdrawn twice
    expect((await agents.list()).map((a) => [a.name, Boolean(a.revoked)])).toEqual(expect.arrayContaining([["Support desk", true], ["Story teller", false]]));
    await expect(agents.withdraw(one.agent.id)).rejects.toThrow("Support desk was withdrawn already");
    await expect(agents.withdraw("a-00000000")).rejects.toThrow("no agent a-00000000");
    // its name is free again
    expect((await agents.create("Support desk", "qa")).agent.id).not.toBe(one.agent.id);
  });

  it("a token nobody holds opens nothing", async () => {
    const { agents, status } = await start();
    const real = await agents.create("Real", "developer");
    expect(await status(`${AGENT_TOKEN_PREFIX}${"x".repeat(43)}`)).toBe(401);
    expect(await status(real.token.slice(0, -1))).toBe(401);
    expect(await status(`${real.token}x`)).toBe(401);
    expect(await status("")).toBe(401);
    // the hash of a token is not a token
    expect(await status(tokenHash(real.token))).toBe(401);
    expect(await status(AGENT_TOKEN_PREFIX + tokenHash(real.token))).toBe(401);
  });

  it("the log names the agent, and can be read by agent", async () => {
    const { agents, connect, log } = await start();
    const first = await agents.create("Holocron for players", "qa");
    const second = await agents.create("Holocron for staff", "qa");
    // two agents in one role, whose clients call themselves the same: before, they were one line in the log
    await (await connect(first.token)).callTool({ name: "say", arguments: { text: "one" } });
    await (await connect(second.token)).callTool({ name: "say", arguments: { text: "two" } });
    await (await connect(second.token)).callTool({ name: "give", arguments: {} });
    const calls = await log();
    expect(new Set(calls.map((c) => c.client)).size).toBe(1);
    expect(calls.map((c) => [c.agentName, c.role, c.tool, c.isError]).reverse()).toEqual([
      ["Holocron for players", "qa", "say", false],
      ["Holocron for staff", "qa", "say", false],
      // reaching for a tool outside its role is recorded under its name too
      ["Holocron for staff", "qa", "give", true],
    ]);
    expect(calls.every((c) => c.agent === first.agent.id || c.agent === second.agent.id)).toBe(true);
  });

  it("the log can be filtered by agent, and a withdrawn agent's calls keep its name", async () => {
    const { agents, connect, log, store } = await start();
    const first = await agents.create("Holocron for players", "qa");
    const second = await agents.create("Holocron for staff", "qa");
    await (await connect(first.token)).callTool({ name: "say", arguments: { text: "one" } });
    await (await connect(second.token)).callTool({ name: "say", arguments: { text: "two" } });
    await log();
    expect((await store.calls({ agent: first.agent.id })).map((c) => c.args)).toEqual(['{"text":"one"}']);
    await agents.withdraw(first.agent.id);
    expect((await store.calls({ agent: first.agent.id }))[0]).toMatchObject({ agent: first.agent.id, agentName: "Holocron for players" });
    // last use is kept for the page
    expect((await agents.list()).find((a) => a.id === second.agent.id)?.lastUsed).toBeTruthy();
  });

  it("the tokens of the server's configuration still work, and name their mode's agent", async () => {
    const { agents, connect, log } = await start();
    await agents.create("Someone else", "qa");
    const main = await connect(MAIN);
    expect((await main.listTools()).tools.map((t) => t.name)).toEqual(["say", "give"]);
    expect(text(await main.callTool({ name: "give", arguments: { count: 7 } }))).toBe("gave 7");
    const role = await connect(QA_ENV);
    expect((await role.listTools()).tools.map((t) => t.name)).toEqual(["say"]);
    await role.callTool({ name: "say", arguments: { text: "as before" } });
    const calls = await log();
    const own = new Map((await agents.list()).filter((a) => a.defined).map((a) => [a.role, a.id]));
    expect(calls.map((c) => [c.role, c.tool, c.agent, c.agentName]).reverse()).toEqual([
      ["developer", "give", own.get("developer"), "Developer"],
      ["qa", "say", own.get("qa"), "Tester"],
    ]);
  });

  it("the token is never stored, and never returned after it was made", async () => {
    const dir = mkdtempSync(join(tmpdir(), "agents-"));
    const file = join(dir, "store.db");
    const { agents, store, connect, log } = await start(file);
    const made = await agents.create("Holocron for players", "qa");
    await (await connect(made.token)).callTool({ name: "say", arguments: { text: "hello" } });
    await log();
    // nothing the service can read back holds it: not the list, not one agent, not what a token is compared with
    const readable = JSON.stringify([await agents.list(), await store.getAgent(made.agent.id), await store.agentTokens(), await store.exportAll(), await store.calls({ limit: 10 })]);
    expect(readable).not.toContain(made.token);
    expect(readable).not.toContain(made.token.slice(AGENT_TOKEN_PREFIX.length));
    expect(JSON.stringify(await agents.list())).not.toContain(tokenHash(made.token));
    expect(Object.keys(made.agent).sort()).toEqual(["created", "id", "keyed", "name", "role"]);
    // what is kept is its SHA-256
    expect((await store.agentTokens()).map((t) => t.tokenHash)).toEqual([tokenHash(made.token)]);
    expect(tokenHash(made.token)).toMatch(/^[0-9a-f]{64}$/);
    // and the database's own files do not hold it either
    await store.close();
    const onDisk = readdirSync(dir).map((name) => readFileSync(join(dir, name)).toString("latin1")).join("\n");
    expect(onDisk).toContain("Holocron for players");
    expect(onDisk).toContain(tokenHash(made.token));
    expect(onDisk).not.toContain(made.token);
    expect(onDisk).not.toContain(made.token.slice(AGENT_TOKEN_PREFIX.length));
  });

  it("a restart keeps the agents: the token made before still opens the role", async () => {
    const dir = mkdtempSync(join(tmpdir(), "agents-"));
    const file = join(dir, "store.db");
    const before = await start(file);
    const made = await before.agents.create("Holocron for players", "qa");
    const withdrawn = await before.agents.create("Old one", "qa");
    await before.agents.withdraw(withdrawn.agent.id);
    await before.store.close();
    const after = await start(file);
    expect(await after.status(made.token)).toBe(200);
    expect(await after.status(withdrawn.token)).toBe(401);
  });

  it("the agents are read once and remembered, until one is added or withdrawn", async () => {
    const { agents, status, reads } = await start();
    const made = await agents.create("One", "qa");
    await status(made.token);
    const after = reads();
    await status(made.token);
    await status(made.token);
    // nothing but the tokens themselves was read again (last use is written at most once a minute)
    expect(reads()).toBe(after);
    // a token that is plainly not one of ours does not reach the store at all
    await status("z".repeat(40));
    expect(reads()).toBe(after);
    await agents.withdraw(made.agent.id);
    expect(await status(made.token)).toBe(401);
    expect(reads()).toBeGreaterThan(after);
  });

  it("refuses an agent without a name or a mode, a second one of the same name, and one too many", async () => {
    const { agents, store } = await start();
    await expect(agents.create("", "qa")).rejects.toThrow(/needs a name/);
    await expect(agents.create("x".repeat(61), "qa")).rejects.toThrow(/needs a name/);
    await expect(agents.create(7, "qa")).rejects.toThrow(AgentProblem);
    await expect(agents.create("Helper", "wizard")).rejects.toThrow("choose the mode the agent works in");
    await expect(agents.create("Helper", undefined)).rejects.toThrow("choose the mode the agent works in");
    await agents.create("  Helper   one ", "qa");
    expect((await agents.list()).find((a) => !a.defined)?.name).toBe("Helper one");
    await expect(agents.create("helper ONE", "developer")).rejects.toThrow(/there is an agent called helper ONE already/);
    for (let i = 1; i < AGENTS_MAX; i++) await store.addAgent({ id: `a-${String(i).padStart(8, "0")}`, name: `n${i}`, role: "qa", tokenHash: tokenHash(`t${i}`) }, "2026-12-16T12:00:00.000Z");
    await expect(agents.create("One too many", "qa")).rejects.toThrow(/has 200 agents already/);
  });
});

describe("the agents the product defines", () => {
  it("are there from the start, one for each mode the server has, and nothing is added", async () => {
    const { agents, store } = await start();
    const listed = await agents.list();
    // this server has two modes: it gets their two agents, in the product's order, with what each is for
    expect(listed.map((a) => [a.name, a.role, a.defined, a.runs, a.keyed, a.off])).toEqual([
      ["Tester", "qa", "qa", "outside", false, undefined],
      ["Developer", "developer", "developer", "outside", false, undefined],
    ]);
    expect(listed.every((a) => (a.about ?? "").length > 20)).toBe(true);
    // a second process, or a second start, makes none twice
    await createAgents({ store: async () => store, role: (name) => name === "qa" || name === "developer" }).define();
    expect((await store.agents()).filter((a) => a.defined)).toHaveLength(2);
    // nothing a defined agent with no key holds is a token
    expect(await store.agentTokens()).toEqual([]);
    expect(DEFINED_AGENTS.map((d) => d.mode).sort()).toEqual(["author", "developer", "gamemaster", "narrator", "qa", "reviewer", "staff", "support"]);
    // the narrator's agent is made and kept, and never listed (#326): a Game Master name set to words only is the Game Master's
    const all = createAgents({ store: async () => store, role: () => true });
    await all.define();
    expect((await store.agents()).some((a) => a.defined === "narrator")).toBe(true);
    expect((await all.list()).map((a) => a.defined)).not.toContain("narrator");
    expect((await all.ofMode("narrator"))?.name).toBe("Narrator");
    // every agent of the product runs in this application but the two a person runs as programs (issue #229)
    expect(DEFINED_AGENTS.filter((d) => d.runs === "outside").map((d) => d.mode).sort()).toEqual(["developer", "qa"]);
  });

  it("a program is connected as one with a key shown once; a new key ends the old one; disconnecting refuses it", async () => {
    const { agents, connect, status, log } = await start();
    const qa = (await agents.list()).find((a) => a.defined === "qa");
    if (!qa) throw new Error("no qa");
    const first = await agents.connect(qa.id);
    expect(first.agent).toMatchObject({ id: qa.id, keyed: true });
    expect(first.token.startsWith(AGENT_TOKEN_PREFIX)).toBe(true);
    expect((await (await connect(first.token)).listTools()).tools.map((t) => t.name)).toEqual(["say"]);
    await (await connect(first.token)).callTool({ name: "say", arguments: { text: "hello" } });
    expect((await log())[0]).toMatchObject({ agent: qa.id, agentName: "Tester" });

    const second = await agents.connect(qa.id);
    expect(await status(first.token)).toBe(401);
    expect(await status(second.token)).toBe(200);
    expect((await agents.disconnect(qa.id)).keyed).toBe(false);
    expect(await status(second.token)).toBe(401);
    await expect(agents.disconnect(qa.id)).rejects.toThrow("Tester has no connection key made here");
    // the configuration's key of its mode is not touched by any of it
    expect(await status(QA_ENV)).toBe(200);
  });

  it("an agent that is off is refused with a sentence, with its own key and its mode's key of the configuration, until it is on again", async () => {
    const { agents, ask, status, connect } = await start();
    const own = new Map((await agents.list()).filter((a) => a.defined).map((a) => [a.role, a]));
    const qa = own.get("qa");
    if (!qa) throw new Error("no qa");
    const key = (await agents.connect(qa.id)).token;
    const hand = await agents.create("Story teller", "qa");
    expect(await status(key)).toBe(200);

    const off = await agents.setOn(qa.id, false, "operator");
    expect(off).toMatchObject({ offBy: "operator" });
    expect(off.off).toBeTruthy();
    for (const token of [key, QA_ENV]) {
      const refused = await ask(token);
      expect(refused.status).toBe(403);
      expect(await refused.text()).toBe(`${offText("Tester")}\n`);
    }
    // another agent of the same mode, and the other modes, are not touched
    expect(await status(hand.token)).toBe(200);
    expect(await status(MAIN)).toBe(200);
    // switching it off twice changes nothing
    expect((await agents.setOn(qa.id, false, "someone else")).offBy).toBe("operator");

    expect((await agents.setOn(qa.id, true, "operator")).off).toBeUndefined();
    expect(await status(key)).toBe(200);
    expect(text(await (await connect(QA_ENV)).callTool({ name: "say", arguments: { text: "back" } }))).toBe("said back");

    // an agent made by hand has a switch too
    await agents.setOn(hand.agent.id, false, "operator");
    expect(await status(hand.token)).toBe(403);
  });

  it("is switched or disconnected, never withdrawn; one that runs here has no key; a withdrawn one cannot be changed", async () => {
    const { agents, store } = await start();
    const developer = (await agents.list()).find((a) => a.defined === "developer");
    if (!developer) throw new Error("no developer");
    await expect(agents.withdraw(developer.id)).rejects.toThrow("Developer is one of this server's own agents: switch it off, or disconnect its key, instead");
    await expect(agents.setOn("a-00000000", false, "operator")).rejects.toThrow("no agent a-00000000");
    const hand = await agents.create("Old helper", "qa");
    await agents.withdraw(hand.agent.id);
    await expect(agents.connect(hand.agent.id)).rejects.toThrow("Old helper was withdrawn: it cannot be changed");
    await expect(agents.setOn(hand.agent.id, false, "operator")).rejects.toThrow(/was withdrawn/);

    const studio = createAgents({ store: async () => store, role: (name) => name === "author" });
    const author = (await studio.list()).find((a) => a.defined === "author");
    expect(author).toMatchObject({ name: "Writer", runs: "here" });
    await expect(studio.connect(author?.id ?? "")).rejects.toThrow("Writer runs in this application: no program connects as it");
  });

  it("lists the Writer and not the reviewer, whose switch is beside Review feedback, and which is kept (#327)", async () => {
    const store = await openStore({});
    const agents = createAgents({ store: async () => store, role: (name) => ["gamemaster", "support", "staff", "narrator", "author", "reviewer"].includes(name) });
    // the Sandbox is merged into the Game Master (#510): its row is kept and hidden; the Writer is an external agent
    expect((await agents.list()).map((a) => a.name)).toEqual(["Game master", "Support", "Writer"]);
    expect((await agents.list()).map((a) => [a.defined, a.inGame === true, a.reached !== undefined])).toEqual([["gamemaster", true, false], ["support", true, false], ["author", false, true]]);
    // a new store makes no Sandbox where the Game Master is: there is nothing to keep
    expect((await agents.list(true)).find((a) => a.defined === "staff")).toBeUndefined();
    // a tell to the Writer's name is answered with where it is reached; the Sandbox is no external agent
    const has = (m: string) => ["gamemaster", "support", "staff", "author"].includes(m);
    expect(Object.keys(externalAgents(has))).toEqual(["author"]);
    expect(externalAgents(has).author?.name).toBe("Writer");
    const reviewer = (await agents.list(true)).find((a) => a.defined === "reviewer");
    expect(reviewer).toMatchObject({ name: "Reviewer", runs: "here" });
    // switched by its id, as the Feedback page does
    expect((await agents.setOn(reviewer?.id ?? "", false, "operator")).off).toBeDefined();
    expect((await agents.ofMode("reviewer"))?.off).toBeDefined();
    await store.close();
  });

  it("shows Core3's agent of the staff mode as its Game Master, in game, where no Game Master of SWG-Source is (#510)", async () => {
    const store = await openStore({});
    const agents = createAgents({ store: async () => store, role: (name) => ["developer", "staff"].includes(name) });
    expect((await agents.list()).filter((a) => a.runs === "here").map((a) => [a.defined, a.name, a.inGame])).toEqual([["staff", "Game master", true]]);
    const sandbox = DEFINED_AGENTS.find((d) => d.mode === "staff");
    if (!sandbox) throw new Error("no staff agent");
    expect(shownDefinition(sandbox, (m) => m === "staff")).toMatchObject({ name: "Game master", inGame: true });
    expect(shownDefinition(sandbox, (m) => m === "staff").hidden).toBeUndefined();
    expect(shownDefinition(sandbox, (m) => m === "gamemaster" || m === "staff")).toMatchObject({ name: "Sandbox", hidden: true, mergedInto: "gamemaster" });
    await store.close();
  });

  it("a restart keeps the switch", async () => {
    const dir = mkdtempSync(join(tmpdir(), "agents-"));
    const file = join(dir, "store.db");
    const before = await start(file);
    const qa = (await before.agents.list()).find((a) => a.defined === "qa");
    await before.agents.setOn(qa?.id ?? "", false, "operator");
    await before.store.close();
    const after = await start(file);
    expect(await after.status(QA_ENV)).toBe(403);
    expect((await after.agents.list()).filter((a) => a.defined).map((a) => a.id)).toContain(qa?.id);
  });
});

describe("approvals name the agent", () => {
  it("who asked is the agent, and two agents asking for the same thing are two approvals", async () => {
    const { agents, connect, store, approvals, given, log } = await start();
    const one = await agents.create("Quartermaster", "developer");
    const two = await agents.create("Paymaster", "developer");
    const first = text(await (await connect(one.token)).callTool({ name: "give", arguments: { count: 5000 } }));
    const second = text(await (await connect(two.token)).callTool({ name: "give", arguments: { count: 5000 } }));
    const again = text(await (await connect(one.token)).callTool({ name: "give", arguments: { count: 5000 } }));
    const id = (t: string) => Number(/waiting for approval (\d+)/.exec(t)?.[1]);
    expect(id(second)).not.toBe(id(first));
    // the same agent asking again is the same approval
    expect(id(again)).toBe(id(first));
    expect((await store.approvals({ states: ["waiting"] })).map((a) => [a.id, a.agentName, a.role]).reverse()).toEqual([
      [id(first), "Quartermaster", "developer"],
      [id(second), "Paymaster", "developer"],
    ]);
    // approved: it runs as that agent, and the log says so
    expect((await approvals.approve(id(first), "operator")).state).toBe("done");
    expect(given).toEqual([5000]);
    expect((await log()).find((c) => c.result.startsWith("gave"))).toMatchObject({ agent: one.agent.id, agentName: "Quartermaster", role: "developer" });
  });

  it("what a withdrawn agent asked for stays, says so, cannot be approved and can still be refused", async () => {
    const { agents, connect, store, approvals, given } = await start();
    const made = await agents.create("Quartermaster", "developer");
    const other = await agents.create("Paymaster", "developer");
    const client = await connect(made.token);
    const id = (t: string) => Number(/waiting for approval (\d+)/.exec(t)?.[1]);
    const first = id(text(await client.callTool({ name: "give", arguments: { count: 5000 } })));
    const second = id(text(await client.callTool({ name: "give", arguments: { count: 6000 } })));
    const others = id(text(await (await connect(other.token)).callTool({ name: "give", arguments: { count: 7000 } })));

    await agents.withdraw(made.agent.id);
    const waiting = await store.approvals({ states: ["waiting"] });
    expect(waiting).toHaveLength(3);
    expect(waiting.find((a) => a.id === first)).toMatchObject({ state: "waiting", agent: made.agent.id, agentName: "Quartermaster" });
    expect(waiting.find((a) => a.id === first)?.agentWithdrawn).toBeTruthy();
    expect(waiting.find((a) => a.id === others)?.agentWithdrawn).toBeUndefined();

    // a withdrawn agent does nothing more, not even through a person's yes
    await expect(approvals.approve(first, "operator")).rejects.toThrow(/was asked for by the agent Quartermaster, whose token was withdrawn .*: it is not run/);
    expect(given).toEqual([]);
    expect((await store.getApproval(first))?.state).toBe("waiting");
    expect(withdrawnText({ id: 3, agent: "a-00000000", agentWithdrawn: "2026-12-16T12:00:00.000Z" })).toContain("the agent a-00000000");
    // it can still be refused
    expect(await approvals.refuse(first, "operator", "the agent is gone")).toMatchObject({ state: "refused", decidedBy: "operator", result: "the agent is gone" });
    expect((await store.getApproval(second))?.state).toBe("waiting");
    // the other agent's is decided as ever
    expect((await approvals.approve(others, "operator")).state).toBe("done");
    expect(given).toEqual([7000]);
  });
});
