import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient, demuxRawStream, dockerFrame, DOCKER_API_VERSION } from "./docker.ts";
import { startFakeDocker, type FakeDocker } from "./fake-docker.ts";

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (closers.length) {
    const close = closers.pop();
    if (close) await close();
  }
});

async function fake(): Promise<FakeDocker> {
  const engine = await startFakeDocker({ whoPath: "/srv/who.json" });
  closers.push(() => engine.close());
  return engine;
}

describe("demuxRawStream", () => {
  it("keeps stdout and stderr as separate strings, stdout frames first in each", () => {
    const buf = Buffer.concat([dockerFrame(1, "out-a"), dockerFrame(2, "err"), dockerFrame(1, "out-b")]);
    expect(demuxRawStream(buf)).toEqual({ stdout: "out-aout-b", stderr: "err" });
  });

  it("returns non-framed text as stdout", () => {
    expect(demuxRawStream(Buffer.from("plain log\n"))).toEqual({ stdout: "plain log\n", stderr: "" });
    expect(demuxRawStream(Buffer.alloc(0))).toEqual({ stdout: "", stderr: "" });
  });
});

describe("docker socket", () => {
  it(`speaks ${DOCKER_API_VERSION} inspect, logs, and an exec hijack`, async () => {
    const engine = await fake();
    engine.set("game", {
      status: "running",
      startedAt: "2026-12-11T00:00:00.123456789Z",
      restarts: 4,
      image: "ghcr.example/game:1",
      logs: Buffer.concat([
        dockerFrame(1, "2026-12-11T00:00:01.000000000Z READY\n"),
        dockerFrame(2, "2026-12-11T00:00:01.100000000Z stderr-line\n"),
      ]),
      whoJson: "{\"ok\":true}\n",
    });
    const client = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5_000 });

    const state = await client.inspect("game");
    expect(state).toEqual({
      status: "running",
      startedAt: "2026-12-11T00:00:00.123456789Z",
      restarts: 4,
      image: "ghcr.example/game:1",
    });

    const logs = await client.logs("game", "1796947199");
    expect(logs.code).toBe(0);
    expect(logs.stdout).toBe("2026-12-11T00:00:01.000000000Z READY\n");
    expect(logs.stderr).toBe("2026-12-11T00:00:01.100000000Z stderr-line\n");
    expect(engine.logQueries).toEqual(["1796947199"]);

    const cat = await client.exec("game", ["cat", "/srv/who.json"]);
    expect(cat).toMatchObject({ code: 0, stdout: "{\"ok\":true}\n", stderr: "" });
    expect(cat.stdoutBytes.toString("utf8")).toBe(cat.stdout);
    expect(engine.upgrades).toBe(1);
    expect(engine.execs).toEqual([{ name: "game", cmd: ["cat", "/srv/who.json"] }]);
  });

  it("reports a missing container without throwing", async () => {
    const engine = await fake();
    const client = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5_000 });
    await expect(client.inspect("gone")).resolves.toEqual({ status: "missing", restarts: 0 });
  });

  it("fails with the socket error when nothing is listening", async () => {
    const client = createDockerClient({ socketPath: "/tmp/openclaw-swg-not-a-socket.sock", timeoutMs: 2_000 });
    await expect(client.inspect("game")).rejects.toThrow(/docker inspect failed:.*ENOENT/);
  });
});
