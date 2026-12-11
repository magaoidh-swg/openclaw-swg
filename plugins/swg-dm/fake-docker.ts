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

export interface FakeContainer {
  status: string;
  startedAt: string;
  restarts: number;
  image: string;
  /** Multiplexed log body. Empty if omitted. */
  logs?: Buffer;
  /** stdout of `cat log/who.json`. Omit for a non-zero cat. */
  whoJson?: string;
}

export interface ExecCall {
  name: string;
  cmd: string[];
}

export interface FakeDocker {
  socketPath: string;
  execs: ExecCall[];
  inspects: string[];
  logQueries: string[];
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

interface StoredExec {
  name: string;
  cmd: string[];
  code: number;
  stdout: string;
  stderr: string;
}

export async function startFakeDocker(): Promise<FakeDocker> {
  const socketPath = join(tmpdir(), `swg-dm-${randomBytes(4).toString("hex")}.sock`);
  await unlink(socketPath).catch(() => undefined);

  const containers = new Map<string, FakeContainer>();
  const execs: ExecCall[] = [];
  const inspects: string[] = [];
  const logQueries: string[] = [];
  const stored = new Map<string, StoredExec>();
  let upgrades = 0;
  let seq = 0;

  function runExec(name: string, cmd: string[]): StoredExec {
    const container = containers.get(name);
    execs.push({ name, cmd });
    if (!container || container.status !== "running") {
      return { name, cmd, code: 1, stdout: "", stderr: `container ${name} is not running` };
    }
    if (cmd[0] === "cat" && cmd[1] === "log/who.json") {
      if (container.whoJson === undefined) {
        return { name, cmd, code: 1, stdout: "", stderr: "cat: log/who.json: No such file" };
      }
      return { name, cmd, code: 0, stdout: container.whoJson, stderr: "" };
    }
    if (cmd[0] === "core3-console") {
      return { name, cmd, code: 0, stdout: "", stderr: "" };
    }
    return { name, cmd, code: 127, stdout: "", stderr: `not found: ${cmd[0] ?? ""}` };
  }

  function framesFor(job: StoredExec | undefined): Buffer {
    if (!job) return Buffer.alloc(0);
    const parts: Buffer[] = [];
    if (job.stdout) parts.push(dockerFrame(1, job.stdout));
    if (job.stderr) parts.push(dockerFrame(2, job.stderr));
    return parts.length ? Buffer.concat(parts) : Buffer.alloc(0);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://docker");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "v1.41") {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "unsupported api version" }));
      return;
    }

    if (parts[1] === "containers" && parts[3] === "json" && req.method === "GET") {
      const name = decodeURIComponent(parts[2] ?? "");
      inspects.push(name);
      const container = containers.get(name);
      if (!container) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: `No such container: ${name}` }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          State: {
            Status: container.status,
            StartedAt: container.startedAt,
            RestartCount: container.restarts,
          },
          Config: { Image: container.image },
        }),
      );
      return;
    }

    if (parts[1] === "containers" && parts[3] === "logs" && req.method === "GET") {
      const name = decodeURIComponent(parts[2] ?? "");
      logQueries.push(url.searchParams.get("since") ?? "");
      const container = containers.get(name);
      if (!container) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: `No such container: ${name}` }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/vnd.docker.raw-stream" });
      res.end(container.logs ?? Buffer.alloc(0));
      return;
    }

    if (parts[1] === "containers" && parts[3] === "exec" && req.method === "POST") {
      const name = decodeURIComponent(parts[2] ?? "");
      const raw = await readBody(req);
      let cmd: string[] = [];
      try {
        cmd = (JSON.parse(raw) as { Cmd?: string[] }).Cmd ?? [];
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "bad exec body" }));
        return;
      }
      if (!containers.has(name)) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: `No such container: ${name}` }));
        return;
      }
      const id = `exec-${++seq}`;
      stored.set(id, runExec(name, cmd));
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ Id: id }));
      return;
    }

    if (parts[1] === "exec" && parts[3] === "json" && req.method === "GET") {
      const job = stored.get(decodeURIComponent(parts[2] ?? ""));
      if (!job) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "no such exec" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ExitCode: job.code }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: `unhandled ${req.method ?? ""} ${url.pathname}` }));
  });

  server.on("upgrade", (req, socket) => {
    upgrades += 1;
    const url = new URL(req.url ?? "/", "http://docker");
    const parts = url.pathname.split("/").filter(Boolean);
    const job = stored.get(decodeURIComponent(parts[2] ?? ""));
    const body = framesFor(job);
    socket.write(
      "HTTP/1.1 101 UPGRADED\r\n" +
        "Content-Type: application/vnd.docker.raw-stream\r\n" +
        "Connection: Upgrade\r\n" +
        "Upgrade: tcp\r\n" +
        "\r\n",
    );
    if (body.length) socket.write(body);
    socket.end();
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
    get upgrades() {
      return upgrades;
    },
    set(name, container) {
      containers.set(name, container);
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await unlink(socketPath).catch(() => undefined);
    },
  };
}
