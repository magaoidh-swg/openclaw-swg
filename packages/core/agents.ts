/**
 * Agents: each one a name, a mode, a switch, and at most one connection key of its own.
 *
 * The product defines its agents: one for each mode the server has (`DEFINED_AGENTS`), made in
 * the store at the first start, so that nobody has to add one. An agent runs in this application
 * (the Studio's authoring agent, the runner's turns) or, for QA and the developer only, is a
 * program that connects to the MCP endpoint with a key: a test runner or a coding agent (the Tester and Developer keys of
 * the page Connect a coding agent, #332). A key made there is shown once; the service keeps only its SHA-256 (the
 * store's `agent` table), so nothing that can be read back opens the server. The keys set in the
 * server's configuration (SWG_MCP_TOKEN, SWG_MCP_TOKEN_<MODE>) belong to the defined agent of their
 * mode: its calls are recorded under it (mcp.ts, `roleAgent`).
 *
 * An agent that is switched off is refused, whatever key it comes with. Agents made by hand keep
 * their key and can be withdrawn.
 *
 * No I/O here but the store.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { NO_KEY, type Agent, type Store } from "./store.js";

/** What every token made here begins with, so one found in a file or a log can be recognised. */
export const AGENT_TOKEN_PREFIX = "swgm_";
export const AGENT_NAME_MAX = 60;
/** Most agents that are not withdrawn: every request's token is compared with each of them. */
export const AGENTS_MAX = 200;
/** A request with an agent's token is written to "last used" at most this often. */
const TOUCH_MS = 60_000;

/** What a person asked for cannot be done; `status` is the HTTP status the page gets. */
export class AgentProblem extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

/** A new token: the prefix and 32 random bytes. */
export function newAgentToken(): string {
  return AGENT_TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

/** What is kept of a token. The token is 256 random bits, so a plain SHA-256 is enough: there is nothing to guess. */
export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Who a token belongs to. `off`: it is switched off, and is refused. */
export interface AgentIdentity {
  id: string;
  name: string;
  role: string;
  off?: string;
}

/** Where an agent runs: in this application, or as a program that connects with a key (a test runner, a coding agent). */
export type Runs = "here" | "outside";

/** An agent the product defines: one for each mode. */
export interface AgentDefinition {
  mode: string;
  name: string;
  /** What it is for, in one or two sentences for the Agents page. */
  about: string;
  runs: Runs;
  /**
   * Kept and not listed with the agents: the narrator, folded into the Game Master as a setting of its names (#326),
   * and the reviewer, which is the button Review feedback on the Feedback page (#327). Its row stays, so its calls are
   * still recorded under it and switched by it.
   */
  hidden?: true;
  /**
   * Told in game (#510): a player or an admin reaches it with /tell and one of its names. The Agents page and the
   * sidebar list these as the in-game agents, and every other one as an external agent.
   */
  inGame?: true;
  /** For an agent that is not told in game: where it is reached, as a tell to one of its names is answered (route.ts). */
  reached?: string;
  /**
   * Merged into the agent of this mode (#510): on a server that has that mode its row is kept hidden, so the calls it
   * made still name it; on one that has not (Core3, whose one agent in game is the staff mode), it is that agent, with
   * its name and what it is for.
   */
  mergedInto?: string;
}

/**
 * The agents of the product, in the order the Agents page lists them. A server gets those whose
 * mode it has. The runner of the agents inside (docs/proposals/agents-inside.md) runs a mode's turn
 * as that mode's agent, and only while it is on.
 */
export const DEFINED_AGENTS: readonly AgentDefinition[] = [
  {
    mode: "gamemaster",
    name: "Game master",
    about:
      "The game master in game, reached by /tell gm: it does what players ask (give me, move me, heal me, spawn this), stages scenes, writes quests, and plays out stories and arcs. What it may do for whom is the server's Rules alone: for the one who asks, for another player, or for everyone. What happens in the game wakes it too.",
    runs: "here",
    inGame: true,
  },
  { mode: "support", name: "Support", about: "Answers players' problems, reached by /tell support: looks them up, proposes a fix, and makes it once a person approves.", runs: "here", inGame: true },
  {
    mode: "staff",
    name: "Sandbox",
    about: "Merged into the Game master (#510): what a player asked it for themselves, the Game master does now, held by the Rules. Not listed: its row is kept so that what it did is still named. Kept for a key of the configuration made for it (SWG_MCP_TOKEN_STAFF).",
    runs: "here",
    hidden: true,
    inGame: true,
    mergedInto: "gamemaster",
  },
  { mode: "narrator", name: "Narrator", about: "Words only: a recap, a letter, what an item is called, the news. Not listed: a Game Master name set to start words only runs with these tools, as the Game Master's. Kept for a key of the configuration made for it (SWG_MCP_TOKEN_NARRATOR).", runs: "here", hidden: true },
  {
    mode: "author",
    name: "Writer",
    about: "Writes with you in the web application: the Studio chat, Write a story, an arc, a season. It reads the game and the lore and saves drafts; a draft reaches the game only once you approve it. It is not reached from the game.",
    runs: "here",
    reached: "works in this server's web application (the Studio), with the people who write the world",
  },
  { mode: "reviewer", name: "Reviewer", about: "The review job: reads the feedback people left and drafts lessons, prompt versions and issue texts, each for a person to approve. Not listed with the agents: it is the button Review feedback on the Feedback page, with its switch beside it (#327).", runs: "here", hidden: true, reached: "is the button Review feedback on the Feedback page of this server's web application" },
  // The two keys of the page Connect a coding agent (#332): not agents a player talks to, but a coding agent or a test runner you run.
  { mode: "qa", name: "Tester", about: "Reads everything, and changes the test characters only: the key for a coding agent's automated tests.", runs: "outside", reached: "is a program the people who run this server connect with its key, never from the game" },
  { mode: "developer", name: "Developer", about: "Everything, code in the game, the database and the console included: the owner's own coding agent. Give its key to nothing a player's message can reach.", runs: "outside", reached: "is a program the owner connects with its key, never from the game" },
];

/**
 * The definition an agent is shown by on a server whose modes are `has` (#510): its own, or for one merged into a mode
 * the server does not have, that mode's (its name, what it is for, in game), listed.
 */
export function shownDefinition(d: AgentDefinition, has: (mode: string) => boolean): AgentDefinition {
  if (!d.mergedInto || has(d.mergedInto)) return d;
  const into = DEFINED_AGENTS.find((x) => x.mode === d.mergedInto);
  if (!into) return d;
  const { hidden: _hidden, mergedInto: _into, ...rest } = d;
  return { ...rest, name: into.name, about: into.about, ...(into.inGame ? { inGame: true as const } : {}) };
}

/**
 * The agents of this server that are not told in game, by mode (#510): a tell to one of their names (a name kept for
 * the Writer, or the agent's own) is answered with where it is reached (route.ts, `externalOf`).
 */
export function externalAgents(has: (mode: string) => boolean): Record<string, { name: string; reached: string }> {
  return Object.fromEntries(DEFINED_AGENTS.filter((d) => d.reached && has(d.mode)).map((d) => [d.mode, { name: d.name, reached: d.reached as string }]));
}

/** The definition of an agent, when the product defines it. */
export const definitionOf = (a: Pick<Agent, "defined">): AgentDefinition | undefined => DEFINED_AGENTS.find((d) => d.mode === a.defined);

/** An agent as the Agents page shows it: the store's record and, for a defined one, what it is for, where it runs and whether it is told in game (#510). */
export type AgentView = Agent & { about?: string; runs?: Runs; inGame?: boolean; reached?: string };

/** What a refused request is told when its agent is switched off. */
export const offText = (name: string) => `the agent ${name} is switched off in this server's web application (Agents, or Connect a coding agent for the Tester and the Developer): a person switches it on again there`;

export interface AgentsOptions {
  store: () => Promise<Store>;
  /** Is this the name of a role an agent can hold on this server? */
  role: (name: string) => boolean;
  now?: () => number;
}

export interface Agents {
  /**
   * Every agent, the defined ones first in their order, then the others newest first, withdrawn ones too. Never a token
   * or its hash. A hidden one (the narrator, the reviewer) only with `all`: the Feedback page shows the reviewer's switch.
   */
  list(all?: boolean): Promise<AgentView[]>;
  /** Make the defined agents this server's modes have and the store lacks. Safe to call again. */
  define(): Promise<void>;
  /**
   * Make an agent by hand, with a key. `token` is returned here and nowhere else, ever. Not offered
   * on the Agents page, where the agents are the defined ones: kept for the agents made so before.
   */
  create(name: unknown, role: unknown): Promise<{ agent: Agent; token: string }>;
  /** A new connection key for an agent that runs outside: returned here once, and any key it had stops working. */
  connect(id: string): Promise<{ agent: AgentView; token: string }>;
  /** Take an agent's key away: a program that connects with it is refused. The agent stays, and can be connected again. */
  disconnect(id: string): Promise<AgentView>;
  /** Switch an agent on or off. Off: every request of it is refused, with its key or its mode's key of the configuration. */
  setOn(id: string, on: boolean, by: string): Promise<AgentView>;
  /** Withdraw the token of an agent made by hand: its next request is refused. The agent stays, so that the log still names it. */
  withdraw(id: string): Promise<Agent>;
  /** The agent this token belongs to; undefined for a token nobody holds, and for a withdrawn one. One that is off says so. */
  find(token: string): Promise<AgentIdentity | undefined>;
  /** The defined agent of a mode, for the keys of the configuration; undefined when the server has none. */
  ofMode(mode: string): Promise<AgentIdentity | undefined>;
  /** Forget what is remembered of the agents: the next `find` reads the store. */
  drop(): void;
}

export function createAgents(o: AgentsOptions): Agents {
  const now = o.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();
  /** The agents that are not withdrawn and have a key, with their hashes as bytes; and the defined agent of each mode. Read once, dropped on every change made here. */
  let known: Promise<{ keys: Array<AgentIdentity & { hash: Buffer }>; modes: Map<string, AgentIdentity> }> | undefined;
  const touched = new Map<string, number>();
  let defined: Promise<void> | undefined;
  const identity = (a: Pick<Agent, "id" | "name" | "role" | "off">): AgentIdentity => ({ id: a.id, name: a.name, role: a.role, ...(a.off ? { off: a.off } : {}) });

  const define = () => {
    defined ??= (async () => {
      const store = await o.store();
      const have = new Set((await store.agents()).map((a) => a.defined).filter(Boolean));
      for (const d of DEFINED_AGENTS) {
        if (have.has(d.mode) || !o.role(d.mode)) continue;
        // merged into an agent this server has (#510): a new server gets none; a running one keeps its row, hidden
        if (d.mergedInto && o.role(d.mergedInto)) continue;
        const id = `a-${randomBytes(4).toString("hex")}`;
        // Two processes may define it together: the store holds one agent for each mode, and the second insert is refused.
        await store.addAgent({ id, name: shownDefinition(d, o.role).name, role: d.mode, defined: d.mode, tokenHash: NO_KEY + id }, iso()).catch(() => undefined);
      }
      // What is remembered is not dropped: every read of it waits for this first (load).
    })();
    // A define that failed is tried again next time.
    defined.catch(() => {
      defined = undefined;
    });
    return defined;
  };

  const load = () => {
    const reading = (async () => {
      await define().catch(() => undefined);
      const store = await o.store();
      const [rows, all] = await Promise.all([store.agentTokens(), store.agents()]);
      const modes = new Map(all.filter((a) => a.defined && !a.revoked).map((a) => [a.defined as string, identity(a)]));
      return { keys: rows.map((r) => ({ ...identity(r), hash: Buffer.from(r.tokenHash, "hex") })), modes };
    })();
    known = reading;
    // A read that failed is not remembered: the next request asks the store again.
    reading.catch(() => {
      if (known === reading) known = undefined;
    });
    return reading;
  };

  /** The definition an agent is shown by on this server (#510): a merged one is the agent it merged into where that is not here. */
  const shown = (a: Pick<Agent, "defined">): AgentDefinition | undefined => {
    const d = definitionOf(a);
    return d ? shownDefinition(d, o.role) : undefined;
  };
  const view = (a: Agent): AgentView => {
    const d = shown(a);
    return d ? { ...a, about: d.about, runs: d.runs, ...(d.inGame ? { inGame: true } : {}), ...(d.reached ? { reached: d.reached } : {}) } : a;
  };
  /** An agent that is there and not withdrawn, or the problem a person is told. */
  const live = async (id: string) => {
    const agent = await (await o.store()).getAgent(id);
    if (!agent) throw new AgentProblem(`no agent ${id}`, 404);
    if (agent.revoked) throw new AgentProblem(`${agent.name} was withdrawn: it cannot be changed`, 409);
    return agent;
  };
  const changed = async (id: string) => {
    known = undefined;
    return view((await (await o.store()).getAgent(id)) as Agent);
  };

  return {
    define,

    async list(hidden = false) {
      await define();
      const all = await (await o.store()).agents();
      const order = (a: Agent) => {
        const i = DEFINED_AGENTS.findIndex((d) => d.mode === a.defined);
        return i < 0 ? DEFINED_AGENTS.length : i;
      };
      // a stable sort keeps the store's newest-first among the agents made by hand; a hidden one is kept and listed only when asked (#326, #327)
      return [...all]
        .filter((a) => hidden || !shown(a)?.hidden)
        .sort((a, b) => order(a) - order(b))
        .map(view);
    },

    async connect(id) {
      const agent = await live(id);
      if (definitionOf(agent)?.runs === "here") throw new AgentProblem(`${agent.name} runs in this application: no program connects as it`, 409);
      const token = newAgentToken();
      await (await o.store()).setAgentKey(id, tokenHash(token), iso());
      return { agent: await changed(id), token };
    },

    async disconnect(id) {
      const agent = await live(id);
      if (!agent.keyed) throw new AgentProblem(`${agent.name} has no connection key made here`, 409);
      if (!agent.defined) throw new AgentProblem(`${agent.name} was made by hand: withdraw it instead`, 409);
      await (await o.store()).setAgentKey(id, NO_KEY + id, iso());
      return changed(id);
    },

    async setOn(id, on, by) {
      const agent = await live(id);
      if (on === !agent.off) return view(agent);
      await (await o.store()).setAgentOff(id, on ? null : iso(), by, iso());
      return changed(id);
    },

    async ofMode(mode) {
      return (await (known ?? load())).modes.get(mode);
    },

    async create(name, role) {
      const called = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
      if (!called || called.length > AGENT_NAME_MAX) throw new AgentProblem(`an agent needs a name of 1 to ${AGENT_NAME_MAX} characters, such as "Holocron for players"`);
      if (typeof role !== "string" || !o.role(role)) throw new AgentProblem("choose the mode the agent works in");
      const store = await o.store();
      const all = await store.agents();
      const standing = all.filter((a) => !a.revoked && !a.defined);
      if (all.some((a) => !a.revoked && a.name.toLowerCase() === called.toLowerCase())) throw new AgentProblem(`there is an agent called ${called} already: the log tells agents apart by name`, 409);
      if (standing.length >= AGENTS_MAX) throw new AgentProblem(`this server has ${standing.length} agents already: withdraw one that is not used`, 409);
      const token = newAgentToken();
      const agent = await store.addAgent({ id: `a-${randomBytes(4).toString("hex")}`, name: called, role, tokenHash: tokenHash(token) }, iso());
      known = undefined;
      return { agent, token };
    },

    async withdraw(id) {
      const store = await o.store();
      const before = await store.getAgent(id);
      if (before?.defined) throw new AgentProblem(`${before.name} is one of this server's own agents: switch it off, or disconnect its key, instead`, 409);
      const done = await store.revokeAgent(id, iso());
      // Dropped whether or not this call changed anything: another process may have withdrawn it.
      known = undefined;
      const agent = await store.getAgent(id);
      if (!agent) throw new AgentProblem(`no agent ${id}`, 404);
      if (!done) throw new AgentProblem(`${agent.name} was withdrawn already`, 409);
      return agent;
    },

    async find(token) {
      // Tokens made here have the prefix: anything else is not asked of the store at all.
      if (!token.startsWith(AGENT_TOKEN_PREFIX)) return undefined;
      const hash = createHash("sha256").update(token).digest();
      let found: AgentIdentity | undefined;
      // Every agent is compared, in the same time whichever matches.
      for (const a of (await (known ?? load())).keys) if (a.hash.length === hash.length && timingSafeEqual(a.hash, hash)) found = identity(a);
      if (found && (touched.get(found.id) ?? 0) < now() - TOUCH_MS) {
        touched.set(found.id, now());
        const id = found.id;
        void o
          .store()
          .then((s) => s.touchAgent(id, iso()))
          .catch(() => undefined);
      }
      return found;
    },

    drop() {
      known = undefined;
    },
  };
}
