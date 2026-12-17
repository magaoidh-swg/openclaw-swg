// The runner's own key (#283): set, it alone opens /runner and the author token is refused there;
// unset, nothing is derived and the author token keeps working, with a warning for the log.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { runnerRoutes, type TurnDesk } from "./desk.ts";
import { RUNNER_KEY_SHARED, runnerKeyOf } from "./runner-key.ts";

const AUTHOR = "a".repeat(32);
const RUNNER = "r".repeat(32);
const noFile = (path: string): string => {
  throw new Error(`no file ${path}`);
};

const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await new Promise((done) => s.close(done));
});

describe("the runner's key", () => {
  it("is its own when set, from the variable or a file, and at least 24 characters", () => {
    expect(runnerKeyOf({ SWG_MCP_RUNNER_KEY: ` ${RUNNER} ` }, AUTHOR, noFile)).toEqual({ key: RUNNER, own: true });
    expect(runnerKeyOf({ SWG_MCP_RUNNER_KEY_FILE: "/run/secrets/runner" }, AUTHOR, () => `${RUNNER}\n`)).toEqual({ key: RUNNER, own: true });
    expect(() => runnerKeyOf({ SWG_MCP_RUNNER_KEY: "short" }, AUTHOR, noFile)).toThrow(/at least 24/);
    // the same value as the author token keeps nothing apart, and the log says so
    expect(runnerKeyOf({ SWG_MCP_RUNNER_KEY: AUTHOR }, AUTHOR, noFile)).toMatchObject({ key: AUTHOR, own: true, warning: expect.stringContaining("same as the author token") });
  });

  it("is the author token while none is set, with the warning; nothing at all without either", () => {
    expect(runnerKeyOf({}, AUTHOR, noFile)).toEqual({ key: AUTHOR, own: false, warning: RUNNER_KEY_SHARED });
    expect(runnerKeyOf({ SWG_MCP_RUNNER_KEY: "  " }, AUTHOR, noFile)).toMatchObject({ key: AUTHOR, own: false });
    expect(runnerKeyOf({}, undefined, noFile)).toEqual({ own: false });
  });

  async function serve(secret: string | undefined): Promise<string> {
    const desk = { claim: async () => undefined } as unknown as TurnDesk;
    const routes = runnerRoutes(desk, secret);
    const server = createServer((req, res) => void routes(req, res, new URL(req.url ?? "/", "http://x").pathname).then((done) => (done ? undefined : res.writeHead(404).end())));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  const claim = (base: string, key: string) => fetch(`${base}/runner/claim`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: "{}" });

  it("set: /runner takes it and refuses the author token", async () => {
    const base = await serve(runnerKeyOf({ SWG_MCP_RUNNER_KEY: RUNNER }, AUTHOR, noFile).key);
    expect((await claim(base, RUNNER)).status).toBe(204);
    const refused = await claim(base, AUTHOR);
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { error: string }).error).toContain("SWG_MCP_RUNNER_KEY");
  });

  it("unset: the author token opens /runner as before", async () => {
    const base = await serve(runnerKeyOf({}, AUTHOR, noFile).key);
    expect((await claim(base, AUTHOR)).status).toBe(204);
    expect((await claim(base, RUNNER)).status).toBe(401);
    // and with neither, /runner says what to set
    const none = await serve(runnerKeyOf({}, undefined, noFile).key);
    const r = await claim(none, AUTHOR);
    expect([r.status, ((await r.json()) as { error: string }).error]).toEqual([503, expect.stringContaining("SWG_MCP_RUNNER_KEY")]);
  });
});
