// Which of the Studio's jobs an instance has (issue #297): from its parts, never its driver's name, and said on
// /runner/jobs with the runner's key, so the Studio connects its authoring agent only where there is one.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { runnerRoutes, STUDIO_JOBS, studioJobs, type TurnDesk } from "./desk.ts";
import { MODES as CORE3_MODES } from "../../drivers/core3/roles.ts";
import { MODES as SWG_MODES } from "../../drivers/swg-source/roles.ts";

const KEY = "r".repeat(32);
const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await new Promise((done) => s.close(done));
});

describe("the Studio's jobs an instance has", () => {
  it("follow its modes and parts: no author mode, no authoring jobs; no reviewer, no review", () => {
    expect(studioJobs({ modes: ["developer", "staff"], voice: false, news: false })).toEqual(["answer"]);
    expect(studioJobs({ modes: ["developer", "author", "reviewer"], voice: true, news: true })).toEqual([...STUDIO_JOBS]);
    expect(studioJobs({ modes: ["author"], voice: false, news: true })).toEqual(["chat", "story", "arc", "suggest", "answer", "news"]);
  });

  it("each driver's own modes: Core3 has answering only, SWG Source the authoring and review jobs", () => {
    expect(studioJobs({ modes: CORE3_MODES.map((m) => m.name), voice: false, news: false })).toEqual(["answer"]);
    expect(studioJobs({ modes: SWG_MODES.map((m) => m.name), voice: true, news: true })).toEqual([...STUDIO_JOBS]);
  });

  async function serve(jobs?: readonly (typeof STUDIO_JOBS)[number][]): Promise<string> {
    const routes = runnerRoutes({} as TurnDesk, KEY, jobs ? { jobs } : {});
    const server = createServer((req, res) => void routes(req, res, new URL(req.url ?? "/", "http://x").pathname).then((done) => (done ? undefined : res.writeHead(404).end())));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("are said on /runner/jobs to the runner's key only; a service that was not told says every job", async () => {
    const base = await serve(["answer"]);
    expect((await fetch(`${base}/runner/jobs`)).status).toBe(401);
    expect(await (await fetch(`${base}/runner/jobs`, { headers: { authorization: `Bearer ${KEY}` } })).json()).toEqual({ jobs: ["answer"] });
    const all = await serve();
    expect(await (await fetch(`${all}/runner/jobs`, { headers: { authorization: `Bearer ${KEY}` } })).json()).toEqual({ jobs: [...STUDIO_JOBS] });
  });
});
