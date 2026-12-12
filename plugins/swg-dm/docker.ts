import http from "node:http";

/**
 * Docker Engine API over the unix socket.
 *
 * swg.mjs shells out to the `docker` CLI, which talks to this same socket.
 * The plugin speaks API v1.41 directly so it does not need the CLI binary or
 * the workspace copy of swg.mjs. v1.41 is the Docker 20.10 API; newer daemons
 * still accept it.
 *
 * Log and exec bodies use the multiplexed raw-stream framing (8-byte header,
 * then a payload). `spawnSync('docker', ['logs', ...])` keeps stdout and
 * stderr apart and swg.mjs concatenates stdout then stderr. Callers do that
 * with the two strings returned here; this module does not interleave them.
 */
export const DOCKER_API_VERSION = "v1.41";

/** Same ceiling as swg.mjs `maxBuffer` on the docker CLI. */
export const MAX_DOCKER_BODY = 256 * 1024 * 1024;

export interface ContainerState {
  status: string;
  startedAt?: string;
  restarts: number;
  image?: string;
}

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout as raw bytes, for output that must not go through a UTF-8 round trip (a database dump). */
  stdoutBytes: Buffer;
}

export interface ExecOptions {
  /** Written to the process's stdin, then stdin is closed. Same as `docker exec -i` with piped input. */
  input?: string | Buffer;
}

export interface LogResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface DockerCall {
  signal?: AbortSignal;
  /** Overrides the client's timeout for this one call (swg.mjs gives tar 900 s, a stop 330 s). */
  timeoutMs?: number;
}

export type LifecycleAction = "start" | "stop" | "restart";

export interface LifecycleResult {
  /** false when the daemon answered 304: already started, or already stopped. */
  changed: boolean;
}

export interface DockerClient {
  inspect(name: string, call?: DockerCall): Promise<ContainerState>;
  logs(name: string, since: string, call?: DockerCall): Promise<LogResult>;
  exec(name: string, cmd: string[], call?: DockerCall, opts?: ExecOptions): Promise<ExecResult>;
  /**
   * POST /containers/<name>/<action>. `stopSeconds` is the `t` query (grace
   * before SIGKILL) for stop and restart. Throws on anything but 204 or 304.
   */
  lifecycle(name: string, action: LifecycleAction, stopSeconds?: number, call?: DockerCall): Promise<LifecycleResult>;
}

export class DockerFailure extends Error {
  constructor(op: string, message: string) {
    super(`docker ${op} failed: ${message}`);
    this.name = "DockerFailure";
  }
}

export function dockerFrame(stream: number, text: string | Buffer): Buffer {
  const payload = typeof text === "string" ? Buffer.from(text) : text;
  const header = Buffer.alloc(8);
  header[0] = stream;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

/**
 * Split a Docker raw stream into stdout and stderr text.
 * A buffer that is not well-formed frames is returned as stdout (TTY logs).
 * Stream type 2 is stderr; every other valid type is stdout.
 */
export function demuxRawStream(buf: Buffer): { stdout: string; stderr: string } {
  const raw = demuxRawBytes(buf);
  return { stdout: raw.stdout.toString("utf8"), stderr: raw.stderr.toString("utf8") };
}

/** `demuxRawStream` without decoding, so binary stdout survives byte for byte. */
export function demuxRawBytes(buf: Buffer): { stdout: Buffer; stderr: Buffer } {
  const none = Buffer.alloc(0);
  if (buf.length === 0) return { stdout: none, stderr: none };
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const type = buf[offset] ?? 0;
    if (type > 2) return { stdout: buf, stderr: none };
    const size = buf.readUInt32BE(offset + 4);
    if (size > buf.length - (offset + 8)) return { stdout: buf, stderr: none };
    const payload = buf.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size;
    if (type === 2) err.push(payload);
    else out.push(payload);
  }
  if (offset !== buf.length) return { stdout: buf, stderr: none };
  return { stdout: Buffer.concat(out), stderr: Buffer.concat(err) };
}

interface HttpResult {
  status: number;
  body: Buffer;
}

function apiPath(suffix: string): string {
  return `/${DOCKER_API_VERSION}${suffix}`;
}

function socketRequest(
  socketPath: string,
  timeoutMs: number,
  opts: {
    method: string;
    path: string;
    body?: string;
    hijack?: boolean;
    signal?: AbortSignal;
    /** Hijacked calls only: written after the upgrade, then the write side is closed (stdin EOF). */
    input?: string | Buffer;
  },
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let upgraded: { destroy(): void } | undefined;
    const onAbort = () => {
      req.destroy();
      upgraded?.destroy();
      finish(new Error("aborted"));
    };
    const finish = (err: Error | null, result?: HttpResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(result as HttpResult);
    };
    const timer = setTimeout(() => {
      req.destroy();
      upgraded?.destroy();
      finish(new Error(`timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const headers: http.OutgoingHttpHeaders = {
      Host: "docker",
      Connection: opts.hijack ? "Upgrade" : "close",
    };
    if (opts.hijack) headers.Upgrade = "tcp";
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";

    const req = http.request(
      {
        socketPath,
        path: opts.path,
        method: opts.method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_DOCKER_BODY) {
            req.destroy();
            finish(new Error(`response exceeds ${MAX_DOCKER_BODY} bytes`));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => finish(null, { status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
        res.on("error", (err) => finish(err));
      },
    );

    req.on("upgrade", (res, socket, head) => {
      upgraded = socket;
      const chunks: Buffer[] = [];
      let total = 0;
      const take = (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_DOCKER_BODY) {
          socket.destroy();
          finish(new Error(`response exceeds ${MAX_DOCKER_BODY} bytes`));
          return;
        }
        chunks.push(chunk);
      };
      if (head.length) take(head);
      // The upgrade socket is paused until resume, and a short body may
      // already be in `head` with `end` queued. Listen before resuming.
      const finishBody = () => finish(null, { status: res.statusCode ?? 101, body: Buffer.concat(chunks) });
      socket.on("data", take);
      socket.on("end", finishBody);
      socket.on("error", (err) => finish(err));
      socket.resume();
      if (socket.readableEnded) finishBody();
      else if (opts.input !== undefined) {
        // Half-close: the daemon sees EOF and closes the process's stdin,
        // while its output keeps arriving on the read side.
        socket.end(opts.input);
      }
    });

    req.on("error", (err) => finish(err));
    if (opts.signal) {
      if (opts.signal.aborted) onAbort();
      else opts.signal.addEventListener("abort", onAbort, { once: true });
    }
    if (opts.body !== undefined) req.end(opts.body);
    else req.end();
  });
}

async function attempt<T>(op: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new DockerFailure(op, msg);
  }
}

interface InspectJson {
  State?: { Status?: string; StartedAt?: string; RestartCount?: number };
  Config?: { Image?: string };
}

interface ExecCreateJson {
  Id?: string;
}

interface ExecInspectJson {
  ExitCode?: number | null;
}

function daemonMessage(body: Buffer): string {
  const text = body.toString("utf8").trim();
  try {
    const parsed = JSON.parse(text) as { message?: unknown };
    if (typeof parsed.message === "string" && parsed.message) return parsed.message;
  } catch {
    // not JSON; keep the text
  }
  return text;
}

export function createDockerClient(opts: { socketPath: string; timeoutMs: number }): DockerClient {
  const call = (
    method: string,
    path: string,
    body: string | undefined,
    hijack: boolean,
    callOpts?: DockerCall,
    input?: string | Buffer,
  ) =>
    socketRequest(opts.socketPath, callOpts?.timeoutMs ?? opts.timeoutMs, {
      method,
      path,
      body,
      hijack,
      signal: callOpts?.signal,
      input,
    });

  return {
    inspect(name, callOpts) {
      return attempt("inspect", async () => {
        const res = await call(
          "GET",
          apiPath(`/containers/${encodeURIComponent(name)}/json`),
          undefined,
          false,
          callOpts,
        );
        // swg.mjs treats every non-zero `docker inspect` as "missing",
        // including a daemon error. A socket error still throws (above).
        if (res.status !== 200) return { status: "missing", restarts: 0 };
        let body: InspectJson;
        try {
          body = JSON.parse(res.body.toString("utf8")) as InspectJson;
        } catch {
          throw new Error("invalid JSON");
        }
        const restarts = Number(body.State?.RestartCount ?? 0);
        const startedAt = body.State?.StartedAt;
        return {
          status: body.State?.Status || "missing",
          startedAt: startedAt ? startedAt : undefined,
          restarts: Number.isFinite(restarts) ? restarts : 0,
          image: body.Config?.Image || undefined,
        };
      });
    },

    logs(name, since, callOpts) {
      return attempt("logs", async () => {
        const q = new URLSearchParams({ stdout: "1", stderr: "1", timestamps: "1" });
        if (since) q.set("since", since);
        const res = await call(
          "GET",
          apiPath(`/containers/${encodeURIComponent(name)}/logs?${q}`),
          undefined,
          false,
          callOpts,
        );
        // `docker logs` is called allowFail: a non-zero exit is still parsed.
        if (res.status !== 200) {
          return { code: res.status, stdout: "", stderr: res.body.toString("utf8") };
        }
        const demuxed = demuxRawStream(res.body);
        return { code: 0, stdout: demuxed.stdout, stderr: demuxed.stderr };
      });
    },

    exec(name, cmd, callOpts, execOpts) {
      const input = execOpts?.input;
      return attempt("exec", async () => {
        const created = await call(
          "POST",
          apiPath(`/containers/${encodeURIComponent(name)}/exec`),
          JSON.stringify({
            AttachStdout: true,
            AttachStderr: true,
            AttachStdin: input !== undefined,
            Tty: false,
            Cmd: cmd,
          }),
          false,
          callOpts,
        );
        if (created.status < 200 || created.status >= 300) {
          return {
            code: created.status,
            stdout: "",
            stderr: created.body.toString("utf8"),
            stdoutBytes: Buffer.alloc(0),
          };
        }
        let createdBody: ExecCreateJson;
        try {
          createdBody = JSON.parse(created.body.toString("utf8")) as ExecCreateJson;
        } catch {
          throw new Error("exec create returned invalid JSON");
        }
        if (!createdBody.Id) throw new Error("exec create returned no id");
        const started = await call(
          "POST",
          apiPath(`/exec/${encodeURIComponent(createdBody.Id)}/start`),
          JSON.stringify({ Detach: false, Tty: false }),
          true,
          callOpts,
          input,
        );
        const demuxed = demuxRawBytes(started.body);
        const inspected = await call(
          "GET",
          apiPath(`/exec/${encodeURIComponent(createdBody.Id)}/json`),
          undefined,
          false,
          callOpts,
        );
        let code = started.status >= 300 ? started.status : 0;
        if (inspected.status >= 200 && inspected.status < 300) {
          let info: ExecInspectJson;
          try {
            info = JSON.parse(inspected.body.toString("utf8")) as ExecInspectJson;
          } catch {
            throw new Error("exec inspect returned invalid JSON");
          }
          code = typeof info.ExitCode === "number" ? info.ExitCode : 1;
        } else {
          code = inspected.status;
        }
        return {
          code,
          stdout: demuxed.stdout.toString("utf8"),
          stderr: demuxed.stderr.toString("utf8"),
          stdoutBytes: demuxed.stdout,
        };
      });
    },

    lifecycle(name, action, stopSeconds, callOpts) {
      return attempt(action, async () => {
        const q = action !== "start" && stopSeconds !== undefined ? `?t=${Math.round(stopSeconds)}` : "";
        const res = await call(
          "POST",
          apiPath(`/containers/${encodeURIComponent(name)}/${action}${q}`),
          undefined,
          false,
          callOpts,
        );
        if (res.status === 204) return { changed: true };
        if (res.status === 304) return { changed: false };
        throw new Error(`HTTP ${res.status}: ${daemonMessage(res.body).slice(0, 1500)}`);
      });
    },
  };
}
