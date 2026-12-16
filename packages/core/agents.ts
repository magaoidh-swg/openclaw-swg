/**
 * Agents: each one a name, a role, and a token of its own.
 *
 * A token used to name a role, set in the server's environment: two agents with one role were one
 * line in the log, and one could not be stopped without the other. Now a person makes an agent in
 * the web application. The service shows its token once and keeps only the SHA-256 of it (the
 * store's `agent` table), so nothing that can be read back, from the store or from the data API,
 * opens the server. Withdrawing an agent's token refuses its next request.
 *
 * The tokens set in the environment (SWG_MCP_TOKEN, SWG_MCP_TOKEN_<ROLE>) still work, and are
 * checked first (mcp.ts). They belong to no agent in this table.
 *
 * No I/O here but the store.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Agent, Store } from "./store.js";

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

/** Who a token belongs to. */
export interface AgentIdentity {
  id: string;
  name: string;
  role: string;
}

export interface AgentsOptions {
  store: () => Promise<Store>;
  /** Is this the name of a role an agent can hold on this server? */
  role: (name: string) => boolean;
  now?: () => number;
}

export interface Agents {
  /** Every agent, withdrawn ones too, newest first. Never a token or its hash. */
  list(): Promise<Agent[]>;
  /** Make an agent. `token` is returned here and nowhere else, ever. */
  create(name: unknown, role: unknown): Promise<{ agent: Agent; token: string }>;
  /** Withdraw an agent's token: its next request is refused. The agent stays, so that the log still names it. */
  withdraw(id: string): Promise<Agent>;
  /** The agent this token belongs to; undefined for a token nobody holds, and for a withdrawn one. */
  find(token: string): Promise<AgentIdentity | undefined>;
  /** Forget what is remembered of the agents: the next `find` reads the store. */
  drop(): void;
}

export function createAgents(o: AgentsOptions): Agents {
  const now = o.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();
  /** The agents that are not withdrawn, with their hashes as bytes. Read once, dropped on every change made here. */
  let known: Promise<Array<AgentIdentity & { hash: Buffer }>> | undefined;
  const touched = new Map<string, number>();

  const load = () => {
    const reading = o
      .store()
      .then((s) => s.agentTokens())
      .then((rows) => rows.map((r) => ({ id: r.id, name: r.name, role: r.role, hash: Buffer.from(r.tokenHash, "hex") })));
    known = reading;
    // A read that failed is not remembered: the next request asks the store again.
    reading.catch(() => {
      if (known === reading) known = undefined;
    });
    return reading;
  };

  return {
    async list() {
      return (await o.store()).agents();
    },

    async create(name, role) {
      const called = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
      if (!called || called.length > AGENT_NAME_MAX) throw new AgentProblem(`an agent needs a name of 1 to ${AGENT_NAME_MAX} characters, such as "Holocron for players"`);
      if (typeof role !== "string" || !o.role(role)) throw new AgentProblem("choose the mode the agent works in");
      const store = await o.store();
      const all = await store.agents();
      const live = all.filter((a) => !a.revoked);
      if (live.some((a) => a.name.toLowerCase() === called.toLowerCase())) throw new AgentProblem(`there is an agent called ${called} already: the log tells agents apart by name`, 409);
      if (live.length >= AGENTS_MAX) throw new AgentProblem(`this server has ${live.length} agents already: withdraw one that is not used`, 409);
      const token = newAgentToken();
      const agent = await store.addAgent({ id: `a-${randomBytes(4).toString("hex")}`, name: called, role, tokenHash: tokenHash(token) }, iso());
      known = undefined;
      return { agent, token };
    },

    async withdraw(id) {
      const store = await o.store();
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
      for (const a of await (known ?? load())) if (a.hash.length === hash.length && timingSafeEqual(a.hash, hash)) found = { id: a.id, name: a.name, role: a.role };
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
