/**
 * Serve a driver's tools over MCP: stdio for a local client, Streamable HTTP
 * with a bearer token for everything else. One instance serves one game server.
 *
 * HTTP is stateless (no sessions, no server-to-client stream): each POST gets
 * its own protocol server over the same tool list, so the tools' own state
 * (the journal) lives as long as the process.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { asCaller, decidedFirstText, NeedsApproval, type AgentRef, type ApprovalCall, type ApprovalPolicy, type Caller, type Claim } from "./approvals.js";
import type { Approval } from "./store.js";
import { ERROR_PREFIX, type PromptDefinition, type ResourceDefinition, type ToolDefinition } from "./tool.js";
import { TURN_TOKEN_PREFIX } from "./turns.js";
import type { TurnOf } from "./roles.js";
import { REVIEW_TOKEN_PREFIX, REVIEWER } from "./review.js";
import { crossSite, keyedPath } from "./same-origin.js";
import { NOT_A_PROXY, NOT_SERVED, seenFrom, type Reach } from "./reach.js";

export interface McpOptions {
  name: string;
  version: string;
  /** Rules that span tools; clients put this in the agent's system prompt. */
  instructions: string;
  tools: readonly ToolDefinition[];
  /** Reference text: guides, the system prompt example. */
  resources?: readonly ResourceDefinition[];
  prompts?: readonly PromptDefinition[];
  /** The role this view of the server belongs to; "gm" when unset. */
  role?: string;
  /**
   * Told about every tool call after it finishes. Must not throw. `person` is set when a person
   * stood behind a call that needed one (with `approval`, the number of the parked call they approved).
   */
  onCall?: (call: { tool: string; args: Record<string, unknown>; result: string; isError: boolean; ms: number; role: string; client: string; agent?: AgentRef; person?: string; approval?: number; ticket?: number; turn?: number; unasked?: true }) => void;
  /** Where a call that needs a person is kept until one decides. Unset: such a call is refused. */
  approvals?: ApprovalGate;
  /**
   * This view's own limits: why it may not make this call, or undefined when it may. Asked before
   * the approval policy and before the tool, for every caller of the view, a person included: a
   * call it refuses is never parked and never run. `by.ticket` is set when the call is the next
   * call of that support ticket's approved plan, which only the service can say (`runTool`'s `by`).
   */
  limits?: (tool: string, args: Record<string, unknown>, signal?: AbortSignal, by?: { ticket?: number; asker?: string; turn?: number; asked?: boolean; team?: boolean; role?: string; person?: string }) => Promise<string | undefined> | string | undefined;
  /**
   * What of this view a client is told now, when that can change between two requests: the tools it lists and the
   * instructions, without the tools a person switched off for this agent (#427, `roleView` in roles.ts). Undefined,
   * or answering undefined: `tools` and `instructions` as they are. `tools` still holds every tool of the view, so a
   * call to one that is not offered reaches `limits` and is refused with its sentence.
   */
  offered?: (turn?: TurnOf) => Promise<Offered | undefined>;
}

/** What a client is told of a view: the tools it lists, and its instructions. */
export interface Offered {
  tools: readonly ToolDefinition[];
  instructions: string;
  /** The rules for this asker, included in the turn's own part of the instructions. */
  turnLimits?: string;
}

/** What a view offers now: `offered` when it says something, else the view's own tools and instructions. */
export async function offeredNow(o: McpOptions, turn?: TurnOf): Promise<Offered> {
  return (await o.offered?.(turn)) ?? { tools: o.tools, instructions: o.instructions };
}

/** What `runTool` needs of the approvals (approvals.ts). */
export interface ApprovalGate {
  /** The role's policy as it stands now: it can change between two calls. */
  policy(role: string): ApprovalPolicy | Promise<ApprovalPolicy>;
  /** Run identical agent calls one at a time until each finishes running or parking. */
  withCall?<T>(call: ApprovalCall, run: () => Promise<T>): Promise<T>;
  /** Does this call change something that waits for a person under the policy `all`? */
  changes?(tool: string, args: Record<string, unknown>, role: string): boolean;
  /** Keep the call for a person (with what `claim` claimed for it); returns what the agent reads. */
  park(call: ApprovalCall, reason: string, claimed?: Claim): Promise<string>;
  /** A person made a risky call themselves; it ran. */
  ranByPerson(call: ApprovalCall, person: string, reasons: readonly string[], result: { text: string; isError: boolean }): Promise<void>;
  /**
   * Under the policy `autonomous`: may this call of the role pass its risky reasons with nobody
   * asked (its list, its counts, its pause)? Unset, or throwing: it may not.
   */
  autonomy?(role: string, tool: string, args: Record<string, unknown>): Promise<{ ok: true } | { ok: false; why: string }>;
  /** A call ran without asking, by its mode's autonomy. */
  ranUnasked?(call: ApprovalCall, reasons: readonly string[], result: { text: string; isError: boolean }): Promise<void>;
  /**
   * Before an agent's call runs: an approval of the same call that waits is claimed (closed, so no person can approve it
   * any more), or a person's decision of it is returned, and then the call does not run. Decided before anything is sent.
   */
  claim?(call: ApprovalCall): Promise<Claim>;
  /** The claimed call ran: each claimed approval says what it answered, and stays closed. */
  settle?(call: ApprovalCall, claim: Claim, result: { text: string; isError: boolean }): Promise<void>;
  /** Preflight refused this call: every waiting approval of the same call is closed with the refusal. */
  refuseWaiting?(call: ApprovalCall, why: string): Promise<void>;
}

export interface HttpOptions {
  port: number;
  /** Default 0.0.0.0 (a container); bind 127.0.0.1 for a local server. */
  host?: string;
  /** Bearer token every request must carry. */
  token: string;
  /** Anything else this server answers besides /mcp and /healthz (the web application). True when it handled the request. */
  web?: (req: IncomingMessage, res: ServerResponse, path: string) => Promise<boolean>;
  /**
   * The paths of `web` that take a key of their own on every request (the runner's, `/runner`): the
   * router's only exceptions, besides /mcp, to the rule that a request which changes something comes
   * from this web application's own page as JSON (same-origin.ts, #415). Every other path is held to it.
   */
  keyed?: readonly string[];
  /**
   * Who may reach the web application (reach.ts, #419): asked before any route of `web` but `keyed`,
   * with the TCP peer and the forwarded address. A client outside SWG_MCP_WEB_ALLOW gets 403.
   */
  reach?: Reach;
  /** Further tokens, each with its own view of the server (fewer tools, its own instructions and prompt). */
  roles?: ReadonlyArray<{ name: string; token: string; options: McpOptions }>;
  /**
   * The agent a token belongs to, with the view of its role (agents.ts). Asked only for a token
   * that is none of the above. Undefined: nobody holds it, or it was withdrawn. It may throw (the
   * store is away): the request is then refused.
   */
  agent?: (token: string) => Promise<{ agent: AgentRef; options: McpOptions } | Refused | undefined>;
  /**
   * The agent a token of the configuration belongs to: the defined agent of its role (agents.ts).
   * Its calls are then recorded under that agent, and one that is switched off is refused.
   * Undefined: none. When it throws (the store is away), the token works as it is, with no agent:
   * the configuration's tokens do not depend on the store.
   */
  roleAgent?: (role: string) => Promise<{ agent: AgentRef } | Refused | undefined>;
  /**
   * The turn a turn's token belongs to (packages/core/turns.ts): the view of its mode, its agent,
   * the turn's player and number, and whether that player asked. Asked only for a token with the turn prefix.
   * Undefined: no running turn has it (it ended, was stopped, or never was), and the request gets 401.
   */
  turn?: (token: string) => Promise<(TurnCaller & { agent?: AgentRef; options: McpOptions }) | Refused | undefined>;
  /**
   * The reviewer's view for a review run's token (packages/core/review.ts): asked only for a token
   * with the review prefix. Undefined: no running review has it, and the request gets 401.
   */
  review?: (token: string) => Promise<{ options: McpOptions } | undefined>;
}

/** A token that is known and may not be used now: the request is refused with this sentence (403). */
export interface Refused {
  refused: string;
}

/** Shortest token the HTTP server accepts: these tools change a live game server. */
export const TOKEN_MIN = 24;
export const MCP_PATH = "/mcp";
export const HEALTH_PATH = "/healthz";

/** Caller details resolved by the service from a turn token. */
export type TurnCaller = { asker: string; turn: number; asked: boolean };

/**
 * `told`: what this request's client is told, when the view offers less than it holds (`offeredNow`, read by the
 * caller before the server is made): its tool list and instructions. A call is still run through the whole view.
 */
export function createMcpServer(o: McpOptions, agent?: AgentRef, turn?: TurnCaller, told?: Offered): Server {
  const names = new Set<string>();
  for (const t of o.tools) {
    if (names.has(t.name)) throw new Error(`duplicate tool name ${t.name}`);
    names.add(t.name);
  }
  const resources = o.resources ?? [];
  const prompts = o.prompts ?? [];
  const server = new Server(
    { name: o.name, version: o.version },
    { capabilities: { tools: {}, ...(resources.length ? { resources: {} } : {}), ...(prompts.length ? { prompts: {} } : {}) }, instructions: told?.instructions ?? o.instructions },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (told?.tools ?? o.tools).map((t) => ({
      name: t.name,
      ...(t.label ? { title: t.label } : {}),
      description: t.description,
      inputSchema: t.parameters as { type: "object" },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const done = await runTool(o, request.params.name, request.params.arguments ?? {}, { id: String(extra.requestId), client: server.getClientVersion()?.name || callerOf(extra.requestInfo?.headers?.["user-agent"]), signal: extra.signal, ...(agent ? { agent } : {}), ...turn });
    return { content: done.content, isError: done.isError };
  });
  if (resources.length) {
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: resources.map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })),
    }));
    server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const r = resources.find((x) => x.uri === request.params.uri);
      if (!r) throw new Error(`unknown resource ${request.params.uri}`);
      return { contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.text }] };
    });
  }
  if (prompts.length) {
    server.setRequestHandler(ListPromptsRequestSchema, async () => ({ prompts: prompts.map(({ name, description }) => ({ name, description })) }));
    server.setRequestHandler(GetPromptRequestSchema, async (request) => {
      const p = prompts.find((x) => x.name === request.params.name);
      if (!p) throw new Error(`unknown prompt ${request.params.name}`);
      return { description: p.description, messages: [{ role: "user" as const, content: { type: "text" as const, text: p.text } }] };
    });
  }
  return server;
}

/**
 * Who is calling, when the client did not say in this connection (over HTTP every request stands alone, so it
 * usually did not): the product name its User-Agent begins with, such as "swg-gamemaster-studio".
 */
export function callerOf(userAgent: string | string[] | undefined): string {
  const first = (Array.isArray(userAgent) ? userAgent[0] : userAgent) ?? "";
  return /^[A-Za-z0-9._-]{1,48}/.exec(first.trim())?.[0] ?? "";
}

/**
 * Run one tool of a view and tell `onCall` about it. Every caller comes through here: an agent
 * over MCP, and the operator in the web application, so both are guarded and recorded alike.
 */
/**
 * The prefixes tool names once carried (`nge_status`, `precu_status`). A caller that still sends
 * one is answered: the name is read without it when no tool has the name as sent.
 */
const OLD_PREFIX = /^(?:nge|precu)_/;

/**
 * Tools that were renamed, by their old name: a caller that still sends it (an agent with an old
 * prompt, a program, a call parked before the rename) is answered by the tool of today, and the log
 * records the new name. `canon` is `lore` since #331, and answers for one more release.
 */
export const RENAMED_TOOLS: Readonly<Record<string, string>> = { canon: "lore" };

/** The name a tool has now, for a name a caller sent: an old prefixed name is read without its prefix, a renamed tool by its new name. */
export function toolName(tools: readonly { name: string }[], sent: string): string {
  if (tools.some((t) => t.name === sent)) return sent;
  const renamed = RENAMED_TOOLS[sent];
  if (renamed && tools.some((t) => t.name === renamed)) return renamed;
  const bare = sent.replace(OLD_PREFIX, "");
  return bare !== sent && tools.some((t) => t.name === bare) ? bare : sent;
}

/** A person decided the same call first (`ApprovalGate.claim`): the call is not made by itself. */
class DecidedFirst extends Error {
  constructor(readonly approval: Approval) {
    super(`approval ${approval.id} was decided first`);
  }
}

export async function runTool(
  o: McpOptions,
  sent: string,
  args: Record<string, unknown>,
  by: {
    id: string;
    client: string;
    role?: string;
    signal?: AbortSignal;
    /** A person is making this call themselves (the operator), or approved it: what needs a person goes on. */
    person?: string;
    /** The parked call this is the run of. */
    approval?: number;
    /** The agent whose token the call came with, or that asked for the parked call. */
    agent?: AgentRef;
    /** The support ticket whose approved plan this call is the next call of. Only the ticket's own service sets it. */
    ticket?: number;
    /** The character the turn this call is made in is about. Only a turn's token sets it (serveHttp). */
    asker?: string;
    /** That turn's number. */
    turn?: number;
    /** That turn was started by the asker's tell, or continues one (#510): only then may it make a request. Only the service sets it. */
    asked?: boolean;
    /** The asker is on the told name's own list of characters (#510): on the team. Only the service sets it. */
    team?: boolean;
  },
): Promise<{ content: Array<{ type: "text"; text: string }>; text: string; isError: boolean }> {
  const started = Date.now();
  // Everything below, the log included, knows the call by the tool's name of today.
  const name = toolName(o.tools, sent);
  const tool = o.tools.find((t) => t.name === name);
  // The arguments as the tool reads them, normalised once before any check (#566): the limits, the approval and the tool see the same.
  let unprepared: string | undefined;
  if (tool?.prepare) {
    try {
      args = tool.prepare(args);
    } catch (e) {
      unprepared = e instanceof Error ? e.message : String(e);
    }
  }
  const role = by.role ?? o.role ?? "gm";
  // The turn goes with the call itself: a call is parked in the catch below, outside asCaller, where
  // callerNow() knows no turn, and an approval without its turn wakes nobody when a person decides (#248).
  const asked: ApprovalCall = { tool: name, args, role, client: by.client, ...(by.agent ? { agent: by.agent } : {}), ...(by.turn !== undefined ? { turn: by.turn } : {}) };
  const run = () => dispatchTool(o, by, asked, tool, unprepared, started);
  if (tool && unprepared === undefined && by.person === undefined && by.approval === undefined && o.approvals?.withCall) {
    return o.approvals.withCall(asked, run);
  }
  return run();
}

async function dispatchTool(o: McpOptions, by: Parameters<typeof runTool>[3], asked: ApprovalCall, tool: ToolDefinition | undefined, unprepared: string | undefined, started: number) {
  const { tool: name, args, role } = asked;
  const gate = o.approvals;
  // The policy is read inside the try: until it is known, the strictest stands.
  const caller: Caller = { tool: name, args, role, client: by.client, ...(by.agent ? { agent: by.agent } : {}), policy: "all", person: by.person, ...(by.approval !== undefined ? { approval: by.approval } : {}), passed: [], ...(by.asker !== undefined ? { asker: by.asker, turn: by.turn, ...(by.asked ? { asked: true } : {}) } : {}) };
  let content: Array<{ type: "text"; text: string }>;
  /** What the claim of the same call's approvals came to, for an agent's call (never a person's, never an approved run). */
  let claim: Claim | undefined;
  if (!tool) {
    // Recorded too: a role reaching for a tool it does not hold is worth seeing.
    content = [{ type: "text", text: `${ERROR_PREFIX}unknown tool ${name}` }];
  } else if (unprepared !== undefined) {
    content = [{ type: "text", text: `${ERROR_PREFIX}${unprepared}` }];
  } else {
    try {
      // A tool can refuse a call under a rule that binds every role, before any approval can be requested.
      // The refusal still closes every waiting approval of this same call, so none stays on the page.
      const blocked = await tool.preflight?.(args, by.signal);
      if (blocked !== undefined) {
        if (gate?.refuseWaiting && by.person === undefined && by.approval === undefined) {
          await gate.refuseWaiting(asked, blocked).catch((e: unknown) => console.error(`[mcp] cannot close a waiting approval the rules now refuse: ${e instanceof Error ? e.message : String(e)}`));
        }
        throw new Error(blocked);
      }
      const refused = await o.limits?.(name, args, by.signal, { ticket: by.ticket, ...(by.asker !== undefined ? { asker: by.asker, turn: by.turn } : {}), ...(by.asked ? { asked: true } : {}), ...(by.team ? { team: true } : {}), role, ...(by.person !== undefined ? { person: by.person } : {}) });
      if (refused !== undefined) throw new Error(refused);
      caller.policy = (await gate?.policy(role)) ?? "risky";
      if (caller.person === undefined && caller.policy === "all" && gate?.changes?.(name, args, role)) throw new NeedsApproval("it changes something, and a person approves every change this role makes");
      // Decided before the call, from the store: a count or a pause that cannot be read makes the call wait.
      if (caller.person === undefined && caller.policy === "autonomous") {
        caller.autonomy = gate?.autonomy ? await gate.autonomy(role, name, args).catch(() => ({ ok: false as const, why: "what this mode may do alone cannot be read now" })) : { ok: false, why: "this server does not keep what a mode may do alone" };
      }
      // One execution of a call a person was asked about: an approval of this same call still waiting from rules that no
      // longer apply is claimed before the call is made, so a person can no longer approve it beside this run; one a
      // person decided first is their decision, and this call is not made by itself.
      if (gate?.claim && by.person === undefined && by.approval === undefined) {
        claim = await gate.claim(asked);
        if ("decided" in claim) throw new DecidedFirst(claim.decided);
      }
      content = (await asCaller(caller, () => tool.execute(by.id, args, by.signal))).content;
    } catch (e) {
      let said: string;
      if (e instanceof DecidedFirst) {
        said = decidedFirstText(e.approval);
        claim = undefined;
      } else if (e instanceof NeedsApproval) {
        // Parked: the call stopped before anything was sent to the game, and the service keeps it for a person.
        said = gate ? await gate.park(asked, e.reason, claim).catch((x: unknown) => `${ERROR_PREFIX}${x instanceof Error ? x.message : String(x)}`) : `${ERROR_PREFIX}${e.message}, and this server keeps no approvals`;
        claim = undefined;
      } else {
        said = `${ERROR_PREFIX}${e instanceof Error ? e.message : String(e)}`;
      }
      content = [{ type: "text", text: said }];
    }
  }
  const isError = content[0]?.text.startsWith(ERROR_PREFIX) === true;
  const text = content.map((c) => c.text).join("\n");
  // A person's own risky call is kept with the approvals, so the page shows everything a person stood behind.
  if (gate && by.person !== undefined && by.approval === undefined && caller.passed.length) {
    await gate.ranByPerson(asked, by.person, caller.passed, { text, isError }).catch((e: unknown) => console.error(`[mcp] cannot record what ${by.person} approved: ${e instanceof Error ? e.message : String(e)}`));
  }
  // A call that passed a risky reason by its mode's autonomy is kept with the approvals: the page lists it, and the counts read it.
  const unasked = caller.unasked?.length ? caller.unasked : undefined;
  if (gate?.ranUnasked && unasked) {
    await gate.ranUnasked(asked, unasked, { text, isError }).catch((e: unknown) => console.error(`[mcp] cannot record what ran without asking: ${e instanceof Error ? e.message : String(e)}`));
  }
  // The claimed approvals say what the call that ran instead answered; they stay closed whatever it said.
  if (gate?.settle && claim && "claimed" in claim && claim.claimed.length) {
    await gate.settle(asked, claim, { text, isError }).catch((e: unknown) => console.error(`[mcp] cannot say why an approval was closed: ${e instanceof Error ? e.message : String(e)}`));
  }
  const stoodBehind = by.person !== undefined && (by.approval !== undefined || caller.passed.length > 0);
  try {
    o.onCall?.({ tool: name, args, result: text, isError, ms: Date.now() - started, role, client: by.client, ...(by.agent ? { agent: by.agent } : {}), ...(stoodBehind ? { person: by.person } : {}), ...(unasked ? { unasked: true } : {}), ...(by.approval !== undefined ? { approval: by.approval } : {}), ...(by.ticket !== undefined ? { ticket: by.ticket } : {}), ...(by.turn !== undefined ? { turn: by.turn } : {}) });
  } catch (e) {
    console.error(`[mcp] onCall failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { content, text, isError };
}

export async function serveStdio(o: McpOptions): Promise<void> {
  await createMcpServer(o).connect(new StdioServerTransport());
}

function sameToken(header: string | undefined, token: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(header ?? ""), digest(`Bearer ${token}`));
}

/** One header's value; a header sent twice counts as its first. */
const header = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

function plain(res: ServerResponse, status: number, text: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", ...headers }).end(text);
}

/** Resolves once listening. `GET /healthz` needs no token and says nothing about the game. */
export function serveHttp(o: McpOptions, http: HttpOptions): Promise<HttpServer> {
  if (http.token.length < TOKEN_MIN) throw new Error(`the bearer token must be at least ${TOKEN_MIN} characters`);
  void createMcpServer(o).close(); // fail at start, not on the first request, when the tool list is bad
  const roles = http.roles ?? [];
  const tokens = new Set([http.token]);
  for (const role of roles) {
    if (role.token.length < TOKEN_MIN) throw new Error(`the bearer token of role ${role.name} must be at least ${TOKEN_MIN} characters`);
    if (tokens.has(role.token)) throw new Error(`the bearer token of role ${role.name} is already in use: every role needs its own`);
    tokens.add(role.token);
    void createMcpServer(role.options).close();
  }
  /**
   * The view the request's token opens: the whole server, a role's, an agent's, or none. Every
   * token of the configuration is compared; a token that is none of them is asked of the agents.
   */
  const viewFor = async (header: string | undefined): Promise<{ options: McpOptions; agent?: AgentRef; turn?: TurnCaller } | Refused | undefined> => {
    let view = sameToken(header, http.token) ? o : undefined;
    let roleName = view ? o.role : undefined;
    for (const role of roles)
      if (sameToken(header, role.token)) {
        view = role.options;
        roleName = role.name;
      }
    if (view) {
      const own = roleName && http.roleAgent ? await http.roleAgent(roleName).catch(() => undefined) : undefined;
      if (own && "refused" in own) return own;
      return { options: view, ...(own ? { agent: own.agent } : {}) };
    }
    const bearer = /^Bearer (\S{1,200})$/.exec(header ?? "")?.[1];
    // A turn's token opens its mode for the length of one turn, for the player who asked.
    if (bearer?.startsWith(TURN_TOKEN_PREFIX)) {
      const found = http.turn ? await http.turn(bearer) : undefined;
      if (!found || "refused" in found) return found;
      const { options, agent, asker, turn, asked } = found;
      return { options, ...(agent ? { agent } : {}), turn: { asker, turn, asked } };
    }
    // A review run's token opens the reviewer's tools while the run lasts (#144, slice 7), as the reviewer's agent.
    if (bearer?.startsWith(REVIEW_TOKEN_PREFIX)) {
      const found = http.review ? await http.review(bearer) : undefined;
      if (!found) return undefined;
      const own = http.roleAgent ? await http.roleAgent(REVIEWER).catch(() => undefined) : undefined;
      if (own && "refused" in own) return own;
      return { options: found.options, ...(own ? { agent: own.agent } : {}) };
    }
    return bearer && http.agent ? http.agent(bearer) : undefined;
  };
  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = (req.url ?? "").split("?")[0];
    if (path === HEALTH_PATH) return plain(res, 200, "ok\n");
    if (path !== MCP_PATH) {
      const own = keyedPath(path ?? "", http.keyed ?? []);
      // Before any route: who may reach the web application at all (#419), and the address judged.
      if (http.reach && !own) {
        const verdict = await http.reach(req.socket.remoteAddress, req.headers["x-forwarded-for"]);
        if (!verdict.ok) return plain(res, 403, verdict.forged ? NOT_A_PROXY(verdict.client) : NOT_SERVED(verdict.client), { "cache-control": "no-store" });
        seenFrom.set(req, verdict);
      }
      // Before any route: a request that changes something comes from the web application's own page (#415).
      const refused = own ? undefined : crossSite({ method: req.method, host: req.headers.host, origin: req.headers.origin, "sec-fetch-site": header(req, "sec-fetch-site"), "content-type": req.headers["content-type"] });
      if (refused) return void res.writeHead(403, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify({ error: refused, crossSite: true }));
      if (http.web && (await http.web(req, res, path ?? ""))) return;
      return plain(res, 404, "not found\n");
    }
    // A store that cannot be asked opens nothing: the token is refused, not let through.
    const view = await viewFor(req.headers.authorization).catch((e: unknown) => {
      console.error(`[mcp] the agents cannot be read, so the token was refused: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    });
    if (!view) return plain(res, 401, "unauthorized\n", { "www-authenticate": "Bearer" });
    if ("refused" in view) return plain(res, 403, `${view.refused}\n`);
    if (req.method !== "POST") return plain(res, 405, "method not allowed\n", { allow: "POST" });
    // What the agent is offered is read for this request: a tool a person switched off is not listed (#427).
    const server = createMcpServer(view.options, view.agent, view.turn, await offeredNow(view.options));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  };
  const httpServer = createHttpServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error(`[mcp] request failed: ${e instanceof Error ? e.message : String(e)}`);
      if (!res.headersSent) plain(res, 500, "internal error\n");
      else res.end();
    });
  });
  return new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(http.port, http.host ?? "0.0.0.0", () => resolve(httpServer));
  });
}
