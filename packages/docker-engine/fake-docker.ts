import { randomBytes } from "node:crypto";
import http from "node:http";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dockerFrame } from "./docker.ts";

/**
 * A Docker Engine that speaks just enough of API v1.41 for the plugin tests.
 * It listens on a unix socket. Nothing here talks to a real daemon.
 */

export interface ExecReply {
  code: number;
  stdout?: string | Buffer;
  stderr?: string;
}

export interface FakeContainer {
  status: string;
  startedAt: string;
  restarts: number;
  image: string;
  /** Multiplexed log body. Empty if omitted. */
  logs?: Buffer;
  /** stdout of `cat <defaults.whoPath>`. Omit for a non-zero cat. */
  whoJson?: string;
  /**
   * Answers any exec first. Return undefined to fall through to the built-ins
   * (the FakeDockerDefaults: who file, ok commands). `input` is the exec's stdin.
   */
  onExec?: (cmd: string[], input: Buffer | undefined) => ExecReply | undefined;
  /** Called after a start, stop, or restart changes the status. */
  onLifecycle?: (action: string) => void;
  /**
   * When this returns true, the exec's start is left open until the client goes away. A test of a
   * call that must give up when the game does not answer.
   */
  holdExec?: (cmd: string[]) => boolean;
}

export interface ExecCall {
  name: string;
  cmd: string[];
  /** stdin as text, when the exec attached it. */
  input?: string;
}

export interface FakeDocker {
  socketPath: string;
  execs: ExecCall[];
  inspects: string[];
  logQueries: string[];
  /** `<action> <name>` plus `t=<n>` when given, e.g. `stop game t=300`. */
  lifecycle: string[];
  upgrades: number;
  set(name: string, container: FakeContainer): void;
  close(): Promise<void>;
}

export function logFrames(lines: Array<{ stream?: 1 | 2; ts: string; text: string }>): Buffer {
  return Buffer.concat(lines.map((line) => dockerFrame(line.stream ?? 1, `${line.ts} ${line.text}\n`)));
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Whether these bytes are the JSON body of an exec's start call (`{"Detach":false,"Tty":false}`), not stdin. */
function isStartBody(bytes: Buffer): boolean {
  if (!bytes.length) return false;
  try {
    const body = JSON.parse(bytes.toString("utf8")) as unknown;
    return typeof body === "object" && body !== null && "Detach" in body;
  } catch {
    return false;
  }
}

interface StoredExec {
  name: string;
  call: ExecCall;
  attachStdin: boolean;
  reply?: ExecReply;
}

/** What a fake container answers by default, before its own onExec. */
export interface FakeDockerDefaults {
  /** `cat <whoPath>` returns the container's whoJson (or fails when unset). */
  whoPath?: string;
  /** Commands (argv[0]) that succeed with no output. */
  okCommands?: readonly string[];
}

export async function startFakeDocker(defaults: FakeDockerDefaults = {}): Promise<FakeDocker> {
  const socketPath = join(tmpdir(), `openclaw-swg-fake-docker-${randomBytes(4).toString("hex")}.sock`);
  await unlink(socketPath).catch(() => undefined);

  const containers = new Map<string, FakeContainer>();
  const execs: ExecCall[] = [];
  const inspects: string[] = [];
  const logQueries: string[] = [];
  const lifecycle: string[] = [];
  const stored = new Map<string, StoredExec>();
  let upgrades = 0;
  let seq = 0;
  const held: Array<{ destroy(): void }> = [];

  function runExec(name: string, cmd: string[], input: Buffer | undefined): ExecReply {
    const container = containers.get(name);
    if (!container || container.status !== "running") {
      return { code: 1, stderr: `container ${name} is not running` };
    }
    const custom = container.onExec?.(cmd, input);
    if (custom) return custom;
    if (defaults.whoPath !== undefined && cmd[0] === "cat" && cmd[1] === defaults.whoPath) {
      if (container.whoJson === undefined) {
        return { code: 1, stderr: `cat: ${defaults.whoPath}: No such file` };
      }
      return { code: 0, stdout: container.whoJson };
    }
    if (cmd[0] !== undefined && defaults.okCommands?.includes(cmd[0])) {
      return { code: 0 };
    }
    return { code: 127, stderr: `not found: ${cmd[0] ?? ""}` };
  }

  function framesFor(reply: ExecReply | undefined): Buffer {
    if (!reply) return Buffer.alloc(0);
    const parts: Buffer[] = [];
    if (reply.stdout && reply.stdout.length) parts.push(dockerFrame(1, reply.stdout));
    if (reply.stderr) parts.push(dockerFrame(2, reply.stderr));
    return parts.length ? Buffer.concat(parts) : Buffer.alloc(0);
  }

  function json(res: http.ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://docker");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "v1.41") {
      json(res, 400, { message: "unsupported api version" });
      return;
    }

    if (parts[1] === "containers" && parts[3] === "json" && req.method === "GET") {
      const name = decodeURIComponent(parts[2] ?? "");
      inspects.push(name);
      const container = containers.get(name);
      if (!container) {
        json(res, 404, { message: `No such container: ${name}` });
        return;
      }
      json(res, 200, {
        State: {
          Status: container.status,
          StartedAt: container.startedAt,
          RestartCount: container.restarts,
        },
        Config: { Image: container.image },
      });
      return;
    }

    if (parts[1] === "containers" && parts[3] === "logs" && req.method === "GET") {
      const name = decodeURIComponent(parts[2] ?? "");
      logQueries.push(url.searchParams.get("since") ?? "");
      const container = containers.get(name);
      if (!container) {
        json(res, 404, { message: `No such container: ${name}` });
        return;
      }
      res.writeHead(200, { "Content-Type": "application/vnd.docker.raw-stream" });
      res.end(container.logs ?? Buffer.alloc(0));
      return;
    }

    const action = parts[3];
    if (
      parts[1] === "containers" &&
      (action === "start" || action === "stop" || action === "restart") &&
      req.method === "POST"
    ) {
      const name = decodeURIComponent(parts[2] ?? "");
      const t = url.searchParams.get("t");
      lifecycle.push(`${action} ${name}${t ? ` t=${t}` : ""}`);
      const container = containers.get(name);
      if (!container) {
        json(res, 404, { message: `No such container: ${name}` });
        return;
      }
      const running = container.status === "running";
      if ((action === "start" && running) || (action === "stop" && !running)) {
        res.writeHead(304);
        res.end();
        return;
      }
      container.status = action === "stop" ? "exited" : "running";
      container.onLifecycle?.(action);
      res.writeHead(204);
      res.end();
      return;
    }

    if (parts[1] === "containers" && parts[3] === "exec" && req.method === "POST") {
      const name = decodeURIComponent(parts[2] ?? "");
      const raw = await readBody(req);
      let body: { Cmd?: string[]; AttachStdin?: boolean };
      try {
        body = JSON.parse(raw) as { Cmd?: string[]; AttachStdin?: boolean };
      } catch {
        json(res, 400, { message: "bad exec body" });
        return;
      }
      if (!containers.has(name)) {
        json(res, 404, { message: `No such container: ${name}` });
        return;
      }
      const id = `exec-${++seq}`;
      const call: ExecCall = { name, cmd: body.Cmd ?? [] };
      execs.push(call);
      stored.set(id, { name, call, attachStdin: body.AttachStdin === true });
      json(res, 201, { Id: id });
      return;
    }

    if (parts[1] === "exec" && parts[3] === "json" && req.method === "GET") {
      const job = stored.get(decodeURIComponent(parts[2] ?? ""));
      if (!job) {
        json(res, 404, { message: "no such exec" });
        return;
      }
      json(res, 200, { ExitCode: job.reply?.code ?? null });
      return;
    }

    json(res, 404, { message: `unhandled ${req.method ?? ""} ${url.pathname}` });
  });

  server.on("upgrade", (req, socket, head) => {
    upgrades += 1;
    const url = new URL(req.url ?? "/", "http://docker");
    const parts = url.pathname.split("/").filter(Boolean);
    const job = stored.get(decodeURIComponent(parts[2] ?? ""));
    socket.write(
      "HTTP/1.1 101 UPGRADED\r\n" +
        "Content-Type: application/vnd.docker.raw-stream\r\n" +
        "Connection: Upgrade\r\n" +
        "Upgrade: tcp\r\n" +
        "\r\n",
    );
    const respond = (input: Buffer | undefined) => {
      if (job) {
        if (input !== undefined) job.call.input = input.toString("utf8");
        job.reply = runExec(job.name, job.call.cmd, input);
      }
      const body = framesFor(job?.reply);
      if (body.length) socket.write(body);
      socket.end();
    };
    // Left open on purpose, until the client goes away or the engine is closed.
    if (job && containers.get(job.name)?.holdExec?.(job.call.cmd)) {
      held.push(socket);
      socket.on("close", () => {
        const at = held.indexOf(socket);
        if (at >= 0) held.splice(at, 1);
      });
      socket.on("error", () => undefined);
      return;
    }
    if (!job?.attachStdin) {
      respond(undefined);
      return;
    }
    // Read stdin until the client half-closes, like the daemon does. Node
    // emits `upgrade` before the request body, so the start call's JSON body
    // (Content-Length bytes) arrives first on the socket; the daemon reads it
    // as the body, not as stdin. Bun's http server has read the body by then
    // and the socket carries stdin only (Bun 1.4.5), so the body is taken off
    // only when it is there.
    const bodyLength = Number(req.headers["content-length"] ?? 0) || 0;
    const chunks: Buffer[] = head.length ? [head] : [];
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.on("end", () => {
      const all = Buffer.concat(chunks);
      respond(isStartBody(all.subarray(0, bodyLength)) ? all.subarray(bodyLength) : all);
    });
  });

  server.on("clientError", (_err, socket) => {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => {
      server.off("error", reject);
      resolve();
    });
  });

  return {
    socketPath,
    execs,
    inspects,
    logQueries,
    lifecycle,
    get upgrades() {
      return upgrades;
    },
    set(name, container) {
      containers.set(name, container);
    },
    async close() {
      for (const socket of held) socket.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await unlink(socketPath).catch(() => undefined);
    },
  };
}
