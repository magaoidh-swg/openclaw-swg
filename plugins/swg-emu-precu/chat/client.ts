// HTTP client for the Core3 agent-chat REST endpoints (swgemu-Core3 issue #65).
// Node's own http/https so the self-signed certificate can be trusted through a
// CA file without touching the process-wide TLS settings.
import http from "node:http";
import https from "node:https";

export type SwgInboxMessage = {
  id: number;
  from: string;
  oid?: number | string;
  account?: number;
  admin_level?: number;
  text: string;
  /** Unix seconds. */
  time?: number;
};

export type SwgInbox = {
  agent?: string;
  lastId?: number;
  messages: SwgInboxMessage[];
};

export type SwgReplyResult = {
  delivered: boolean;
  parts?: number;
  reason?: string;
};

export class SwgApiError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "SwgApiError";
    this.status = status;
  }
  /** 401/403: the token is wrong, so retrying will not help until config changes. */
  get isAuthFailure(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

export type SwgClientOptions = {
  baseUrl: string;
  token: string;
  /** PEM bundle trusted for the server certificate. */
  ca?: string | Buffer;
  insecureSkipVerify?: boolean;
  /** Extra time on top of the long-poll wait before a request is abandoned. */
  requestSlackMs?: number;
};

export type SwgClient = {
  fetchInbox(params: { after: number; waitSeconds: number; signal?: AbortSignal }): Promise<SwgInbox>;
  sendReply(params: { to: string; body: string; signal?: AbortSignal }): Promise<SwgReplyResult>;
};

/** The server accepts at most this many characters per reply call. */
export const MAX_REPLY_BODY_CHARS = 3840;

type JsonResponse = { status: number; body: unknown };

function requestJson(
  options: SwgClientOptions,
  method: "GET" | "POST",
  path: string,
  timeoutMs: number,
  payload: unknown,
  signal?: AbortSignal,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }
    const url = new URL(options.baseUrl + path);
    const isHttps = url.protocol === "https:";
    const data = payload === undefined ? undefined : Buffer.from(JSON.stringify(payload), "utf8");
    const headers: Record<string, string | number> = {
      authorization: `Bearer ${options.token}`,
      accept: "application/json",
    };
    if (data) {
      headers["content-type"] = "application/json";
      headers["content-length"] = data.length;
    }
    const requestOptions: https.RequestOptions = { method, headers, timeout: timeoutMs };
    if (isHttps) {
      if (options.ca) requestOptions.ca = options.ca;
      if (options.insecureSkipVerify) requestOptions.rejectUnauthorized = false;
    }
    const req = (isHttps ? https : http).request(url, requestOptions, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let body: unknown;
        try {
          body = text ? JSON.parse(text) : undefined;
        } catch {
          body = undefined;
        }
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    const onAbort = () => req.destroy(signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("timeout", () => req.destroy(new SwgApiError(`${method} ${path} timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
    req.on("close", () => signal?.removeEventListener("abort", onAbort));
    if (data) req.write(data);
    req.end();
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Map an HTTP result to the body, or throw the server's error_message. */
function unwrap(what: string, response: JsonResponse): Record<string, unknown> {
  const body = isRecord(response.body) ? response.body : undefined;
  const serverError = typeof body?.error_message === "string" ? body.error_message : undefined;
  if (response.status < 200 || response.status >= 300) {
    throw new SwgApiError(
      `${what} failed (HTTP ${response.status})${serverError ? `: ${serverError}` : ""}`,
      response.status,
    );
  }
  if (!body) throw new SwgApiError(`${what} returned no JSON body`, response.status);
  if (body.status !== "OK") {
    throw new SwgApiError(`${what} failed: ${serverError ?? `status ${String(body.status)}`}`, response.status);
  }
  return body;
}

export function parseInboxMessage(value: unknown): SwgInboxMessage | undefined {
  if (!isRecord(value)) return undefined;
  const id = value.id;
  const from = value.from;
  const text = value.text;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0) return undefined;
  if (typeof from !== "string" || !from.trim()) return undefined;
  if (typeof text !== "string") return undefined;
  const message: SwgInboxMessage = { id, from: from.trim(), text };
  if (typeof value.oid === "number" || typeof value.oid === "string") message.oid = value.oid;
  if (typeof value.account === "number") message.account = value.account;
  if (typeof value.admin_level === "number") message.admin_level = value.admin_level;
  if (typeof value.time === "number") message.time = value.time;
  return message;
}

export function createSwgClient(options: SwgClientOptions): SwgClient {
  const slack = options.requestSlackMs ?? 15_000;
  return {
    async fetchInbox({ after, waitSeconds, signal }) {
      const query = `?after=${encodeURIComponent(String(Math.max(0, Math.floor(after))))}&wait=${encodeURIComponent(String(waitSeconds))}`;
      const response = await requestJson(
        options,
        "GET",
        `/v1/chat/agent/inbox/${query}`,
        waitSeconds * 1000 + slack,
        undefined,
        signal,
      );
      const body = unwrap("inbox poll", response);
      const raw = Array.isArray(body.messages) ? body.messages : [];
      const messages: SwgInboxMessage[] = [];
      for (const entry of raw) {
        const message = parseInboxMessage(entry);
        if (message) messages.push(message);
      }
      messages.sort((a, b) => a.id - b.id);
      return {
        agent: typeof body.agent === "string" ? body.agent : undefined,
        lastId: typeof body.last_id === "number" ? body.last_id : undefined,
        messages,
      };
    },
    async sendReply({ to, body, signal }) {
      if (body.length > MAX_REPLY_BODY_CHARS) {
        throw new SwgApiError(`reply body is ${body.length} characters; the limit is ${MAX_REPLY_BODY_CHARS}`);
      }
      const response = await requestJson(options, "POST", "/v1/chat/agent/reply/", slack + 15_000, { to, body }, signal);
      const result = unwrap("reply", response);
      return {
        delivered: result.delivered === true,
        parts: typeof result.parts === "number" ? result.parts : undefined,
        reason: typeof result.reason === "string" ? result.reason : undefined,
      };
    },
  };
}

/**
 * Split a reply into bodies the server accepts. The server turns each body into
 * at most 16 tells of 240 characters and refuses a body that needs more. It packs
 * short lines together but starts a line that does not fit on a new tell, so
 * many lines just over 120 characters can take a tell each: 1500 characters fit
 * in 16 tells whatever the layout.
 */
export const REPLY_CHUNK_CHARS = 1500;

/**
 * Send a reply as one or more reply calls. Stops at the first undelivered part
 * (the character went offline) and reports it.
 */
export async function sendChunkedReply(
  client: SwgClient,
  params: { to: string; text: string; signal?: AbortSignal },
): Promise<SwgReplyResult & { calls: number }> {
  const chunks = chunkReply(params.text);
  let parts = 0;
  let calls = 0;
  for (const body of chunks) {
    const result = await client.sendReply({ to: params.to, body, signal: params.signal });
    calls += 1;
    if (!result.delivered) return { delivered: false, parts, reason: result.reason, calls };
    parts += result.parts ?? 1;
  }
  return { delivered: calls > 0, parts, calls };
}

/** `swg-emu-precu:Han`, `Han` (or the pre-split `swg:Han`) -> `Han`; undefined when it cannot be a character name. */
export function normalizeSwgTarget(raw: string): string | undefined {
  const name = raw.trim().replace(/^(?:swg-emu-precu|swg):/i, "").trim();
  return /^[A-Za-z][A-Za-z0-9'_-]{0,39}$/.test(name) ? name : undefined;
}

export function chunkReply(text: string, limit = REPLY_CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    let cut = rest.lastIndexOf(" ", limit);
    const newline = rest.lastIndexOf("\n", limit);
    if (newline > cut) cut = newline;
    if (cut < limit / 2) cut = limit;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
