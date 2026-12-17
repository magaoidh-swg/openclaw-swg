/**
 * The Core3 fork's agent chat, as this service reads and answers it (docs/systems/agent-chat.md in
 * the fork): a long poll of the REST inbox, `GET /v1/chat/agent/inbox/?after=<id>&wait=<s>`, which
 * hands over each tell and mail staff sent to the agent's name with the sender's admin level, and
 * `POST /v1/chat/agent/reply/ {to, body}`, which sends tells from that name and says whether they
 * were delivered. The REST server takes `Authorization: Bearer <Core3.RESTServer.APIToken>`, and
 * often serves TLS with its own certificate: it is trusted through a CA file, or not checked when
 * a person says so, never through the process-wide TLS settings.
 *
 * The inbox is one queue: a poll drops every message up to `after` for every reader, and a newer
 * poll ends an older one's wait. Two readers of one game's inbox lose each other's messages: this
 * is the only one, and it runs when the settings say so (`tellIntake`, off by default).
 */
import http from "node:http";
import https from "node:https";

export interface ChatMessage {
  id: number;
  from: string;
  /** The sender's account's admin level; 0 for the server's own events (from `Server`). */
  adminLevel?: number;
  text: string;
  /** Unix seconds. */
  time?: number;
  /** `mail` for a mail; unset for a tell. */
  kind?: string;
  subject?: string;
}

export interface ChatInbox {
  /** The agent's name in game (Core3.AgentChat.Name). */
  agent?: string;
  /** The newest id the server has issued; lower than a saved `after` after the game started again. */
  lastId?: number;
  messages: ChatMessage[];
}

export interface ChatClient {
  fetchInbox(params: { after: number; waitSeconds: number; signal?: AbortSignal }): Promise<ChatInbox>;
  /** Send a reply as tells from the agent's name. Throws when it was not delivered (the character is offline) or refused. */
  reply(params: { to: string; text: string; signal?: AbortSignal }): Promise<void>;
}

export interface ChatClientOptions {
  baseUrl: string;
  token: string;
  /** PEM bundle trusted for the server's certificate. */
  ca?: string | Buffer;
  insecureSkipVerify?: boolean;
  /** Time on top of the long poll's wait before a request is abandoned. */
  slackMs?: number;
}

export class ChatProblem extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** The server turns each body into at most 16 tells of 240 characters and refuses more: 1500 characters fit whatever the layout. */
export const REPLY_CHUNK = 1500;

export function chunkReply(text: string, limit = REPLY_CHUNK): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    let cut = Math.max(rest.lastIndexOf(" ", limit), rest.lastIndexOf("\n", limit));
    if (cut < limit / 2) cut = limit;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseMessage(v: unknown): ChatMessage | undefined {
  if (!isRecord(v)) return undefined;
  if (typeof v.id !== "number" || !Number.isSafeInteger(v.id) || v.id < 0) return undefined;
  if (typeof v.from !== "string" || !v.from.trim() || typeof v.text !== "string") return undefined;
  return {
    id: v.id,
    from: v.from.trim(),
    text: v.text,
    ...(typeof v.admin_level === "number" ? { adminLevel: v.admin_level } : {}),
    ...(typeof v.time === "number" ? { time: v.time } : {}),
    ...(typeof v.kind === "string" && v.kind ? { kind: v.kind } : {}),
    ...(typeof v.subject === "string" ? { subject: v.subject } : {}),
  };
}

export function createChatClient(o: ChatClientOptions): ChatClient {
  const slack = o.slackMs ?? 15_000;
  function request(method: "GET" | "POST", path: string, timeoutMs: number, payload: unknown, signal?: AbortSignal): Promise<{ status: number; body: unknown }> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new ChatProblem("aborted"));
      const url = new URL(o.baseUrl.replace(/\/+$/, "") + path);
      const data = payload === undefined ? undefined : Buffer.from(JSON.stringify(payload), "utf8");
      const headers: Record<string, string | number> = { authorization: `Bearer ${o.token}`, accept: "application/json" };
      if (data) Object.assign(headers, { "content-type": "application/json", "content-length": data.length });
      const options: https.RequestOptions = { method, headers, timeout: timeoutMs };
      if (url.protocol === "https:") {
        if (o.ca) options.ca = o.ca;
        if (o.insecureSkipVerify) options.rejectUnauthorized = false;
      }
      const req = (url.protocol === "https:" ? https : http).request(url, options, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("error", reject);
        res.on("end", () => {
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(parts).toString("utf8"));
          } catch {
            body = undefined;
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      });
      const onAbort = () => req.destroy(new ChatProblem("aborted"));
      signal?.addEventListener("abort", onAbort, { once: true });
      req.on("timeout", () => req.destroy(new ChatProblem(`${method} ${path} timed out after ${timeoutMs} ms`)));
      req.on("error", reject);
      req.on("close", () => signal?.removeEventListener("abort", onAbort));
      if (data) req.write(data);
      req.end();
    });
  }
  function unwrap(what: string, r: { status: number; body: unknown }): Record<string, unknown> {
    const body = isRecord(r.body) ? r.body : undefined;
    const said = typeof body?.error_message === "string" ? body.error_message : undefined;
    if (r.status < 200 || r.status >= 300) throw new ChatProblem(`${what} failed (HTTP ${r.status})${said ? `: ${said}` : ""}`, r.status);
    if (!body || body.status !== "OK") throw new ChatProblem(`${what} failed: ${said ?? "no answer the service can read"}`, r.status);
    return body;
  }
  return {
    async fetchInbox({ after, waitSeconds, signal }) {
      const body = unwrap("the inbox", await request("GET", `/v1/chat/agent/inbox/?after=${Math.max(0, Math.floor(after))}&wait=${waitSeconds}`, waitSeconds * 1000 + slack, undefined, signal));
      const messages = (Array.isArray(body.messages) ? body.messages : []).map(parseMessage).filter((m): m is ChatMessage => m !== undefined).sort((a, b) => a.id - b.id);
      return { ...(typeof body.agent === "string" ? { agent: body.agent } : {}), ...(typeof body.last_id === "number" ? { lastId: body.last_id } : {}), messages };
    },
    async reply({ to, text, signal }) {
      for (const body of chunkReply(text)) {
        const r = unwrap("the reply", await request("POST", "/v1/chat/agent/reply/", slack + 15_000, { to, body }, signal));
        if (r.delivered !== true) throw new ChatProblem(`${to} is ${typeof r.reason === "string" ? r.reason : "not reachable"}: the game did not deliver the reply`);
      }
    },
  };
}
