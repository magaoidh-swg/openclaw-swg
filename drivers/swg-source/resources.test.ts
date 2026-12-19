// The resource report, the whole path: a made-up database container answers the reader's sqlplus
// run the way the game's schema would (packages/core/resources.fixture.ts), the cluster container
// serves the game's two resource tables, and the store keeps the readings. No real database is
// ever asked.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { logFrames, startFakeDocker, type ExecReply } from "../../packages/docker-engine/fake-docker.ts";
import { runTool, type McpOptions } from "../../packages/core/mcp.ts";
import { CRATE_REFUSAL, resourceScript } from "../../packages/core/resources.ts";
import { TABLES_RETRY_MS } from "./resources.ts";
import { answer, DISTRIBUTION_TAB, GAME_TIME, madeUpGame, OXAXIS, QUADRENE, TREE_TAB, VENDU, type MadeUpGame } from "../../packages/core/resources.fixture.ts";
import { sharedStore } from "../../packages/core/store.ts";
import { changesSomething } from "./changes.ts";
import { holds, MODES, refusal, roleNamed, roleOptions } from "./roles.ts";
import { buildStf } from "./quest-items.ts";
import { createServer } from "./server.ts";
import { createTools, resolveSettings } from "./tools.ts";
import { helloTen } from "./hello.fixture.ts";

const START = Date.parse("2026-12-16T12:00:00Z");
/** The game's war score table, as far as the service reads it. */
const WAR_TAB = ["CategoryName\tCategoryScoreWeight\tRegionPlanet\tGcwRegionDefender\tNotifyOnPercentileChange\tGcwGroup1\tGcwGroup2", "s\ti[0]\ts\tb[0]\tb[0]\ts\ts", "naboo_pvp\t100000\t\t\t\tgalaxy\tnaboo", "gcw_region_naboo_3\t100000\tnaboo\t1\t\tgalaxy\tnaboo", ""].join("\r\n");
/** The game's string file gcw_regions, in its real format: a name for each category, and none for naboo_pvp. Made-up names. */
const WAR_NAMES = Buffer.from(buildStf({ gcw_region_naboo_3: "Naboo Eastern Plains", gcw_region_lok_1: "Lok Westerly" })).toString("base64");
const MIN = 60_000;

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

async function boot(opts: { settings?: Record<string, unknown>; storyFile?: string; noDatabase?: boolean } = {}) {
  const engine = await startFakeDocker();
  closers.push(() => engine.close());
  let events = Buffer.alloc(0);
  const state = { now: START, game: madeUpGame() as MadeUpGame, sqlError: "" as string, cut: false, tables: true, names: WAR_NAMES as string | undefined, inputs: [] as string[], bridge: [] as string[] };
  engine.set("nge", {
    status: "running",
    startedAt: "2026-12-16T06:00:00.000000000Z",
    restarts: 0,
    image: "swgnge-swg:test",
    logs: logFrames([{ ts: "2026-12-16T06:01:00.000000000Z", text: "Cluster swg is ready for players." }]),
    onExec(cmd): ExecReply | undefined {
      // the game's own two resource tables, read once a day
      if (cmd[0] === "cat") {
        if (!state.tables) return { code: 1, stderr: "cat: No such file or directory" };
        if (cmd.at(-1)?.endsWith("/resource/resource_tree.tab")) return { code: 0, stdout: TREE_TAB };
        if (cmd.at(-1)?.endsWith("/resource/resource_distribution.tab")) return { code: 0, stdout: DISTRIBUTION_TAB };
        if (cmd.at(-1)?.endsWith("/gcw/gcw_score_category.tab")) return { code: 0, stdout: WAR_TAB };
        return { code: 1, stderr: "cat: No such file or directory" };
      }
      // the game's names for its war regions: a binary string file, read as base64
      if (cmd[0] === "base64" && cmd.at(-1)?.endsWith("/serverdata/string/en/gcw_regions.stf")) return state.names === undefined ? { code: 1, stderr: "base64: No such file or directory" } : { code: 0, stdout: state.names };
      if (cmd[0] === "sh" && cmd[2]?.includes("ServerConsole")) {
        const m = /^game any runScript gm\.gm_bridge (\w+) (.*)$/.exec(cmd[5] ?? "");
        if (!m) return { code: 0, stdout: "" };
        const id = new URLSearchParams(m[2]).get("id");
        // the bridge this service speaks; not one of the calls a test counts
        if (m[1] === "hello") return { code: 0, stdout: `${helloTen(id)}\n` };
        state.bridge.push(m[1] ?? "");
        // a player verb answers `accepted`, and its outcome is a line of the events file
        events = Buffer.concat([events, Buffer.from(`${JSON.stringify({ ts: new Date(state.now).toISOString(), type: "result", id, ok: true, detail: "WHERE\nplanet: naboo\nposition: -4860 4160, day" })}\n`)]);
        return { code: 0, stdout: `OK ${id} accepted\n` };
      }
      if (cmd[0] === "sh" && cmd[2]?.includes("SIZE")) {
        const offset = Number(cmd[5]);
        const body = offset < events.length ? events.subarray(offset, offset + Number(cmd[6])) : Buffer.alloc(0);
        return { code: 0, stdout: Buffer.concat([Buffer.from(`SIZE ${events.length} 100\n`), body]) };
      }
      return undefined;
    },
  });
  if (!opts.noDatabase) {
    engine.set("nge-db", {
      status: "running",
      startedAt: "2026-12-16T06:00:00.000000000Z",
      restarts: 0,
      image: "oracle-free:test",
      onExec(cmd, input) {
        if (cmd[0] !== "sqlplus") return undefined;
        state.inputs.push(input?.toString("utf8") ?? "");
        if (state.sqlError) return { code: 1, stdout: `${state.sqlError}\n` };
        return { code: 0, stdout: answer(state.game, state.cut) };
      },
    });
  }
  const settings = resolveSettings({ serverContainer: "nge", databaseContainer: "nge-db", dbConnect: "u/p@localhost/FREEPDB1", socketPath: engine.socketPath, resultWaitMs: 2000, pollIntervalMs: 5, storyFile: opts.storyFile, ...opts.settings });
  const docker = createDockerClient({ socketPath: engine.socketPath, timeoutMs: 5000 });
  const clock = { now: () => state.now };
  const server = createServer(settings, docker, clock);
  const store = await sharedStore({ file: opts.storyFile }, settings);
  return { server, state, settings, docker, clock, store, resources: server.resources };
}

describe("a reading", () => {
  it("is one read-only sqlplus run of the constant script, and is kept in the store", async () => {
    const { resources, state, store } = await boot();
    expect(await resources.tool({ planet: "naboo" })).toBe("There is no reading yet. resources action=refresh reads now.");
    const text = await resources.tool({ action: "refresh" });
    expect(text).toBe("Read: 3 live type(s) on 3 planet(s), 2 harvester line(s), 2 type(s) on offer.\nNothing changed since the reading before.");
    // nothing an agent typed is in what the database was sent
    expect(state.inputs).toEqual([resourceScript()]);
    const last = await store.lastResourceReading();
    expect(last).toMatchObject({ ts: "2026-12-16T12:00:00.000Z", gameTime: GAME_TIME, saveAge: 240, types: 3 });
    expect(JSON.parse(last?.data ?? "{}")).toMatchObject({ gameTime: GAME_TIME, types: [{ name: "Oxaxis" }, { name: "Vendu" }, { name: "Lowpet" }] });
    // what was offered is kept from the first reading on, so a trend has a beginning
    expect(await store.resourcePrices()).toEqual([
      { ts: "2026-12-16T12:00:00.000Z", resource: "Oxaxis", class: "iron_kammris", lots: 6, low: 4, median: 5.25, high: 9.5 },
      { ts: "2026-12-16T12:00:00.000Z", resource: "Vendu", class: "fiberplast_naboo", lots: null },
    ]);
    expect(await store.resourceChanges()).toEqual([]);
  });

  it("is made by the timer when the newest is older than the interval, and not before; a restart does not read early", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "swg-resources-")), "stories.db");
    const first = await boot({ storyFile: file });
    expect((await first.resources.tick())?.types).toHaveLength(3);
    first.state.now += 14 * MIN;
    expect(await first.resources.tick()).toBeUndefined();
    expect(first.state.inputs).toHaveLength(1);
    // the service starts again on the same store, a minute later: the reading is still there, and still fresh
    const second = await boot({ storyFile: file });
    second.state.now = first.state.now + MIN - 1000;
    expect(await second.resources.tick()).toBeUndefined();
    expect(second.state.inputs).toEqual([]);
    expect(await second.resources.tool({ planet: "naboo" })).toContain("Resources on naboo: 3 live type(s). Read 2026-12-16T12:00Z, 15 min ago.");
    second.state.now += 1000;
    expect((await second.resources.tick())?.at).toBe("2026-12-16T12:15:00.000Z");
    expect(second.state.inputs).toHaveLength(1);
  });

  it("is read every resourceMinutes, a setting from a minute to a day", async () => {
    expect(resolveSettings({}).resourceMinutes).toBe(15);
    expect(resolveSettings({}).resourceTimeScale).toBe(86_400);
    expect(resolveSettings({ resourceMinutes: 0.2 }).resourceMinutes).toBe(1);
    expect(resolveSettings({ resourceMinutes: 100_000 }).resourceMinutes).toBe(1440);
    const { resources, state } = await boot({ settings: { resourceMinutes: 5 } });
    await resources.tick();
    state.now += 5 * MIN;
    await resources.tick();
    expect(state.inputs).toHaveLength(2);
  });

  it("on demand is not made more than once a minute", async () => {
    const { resources, state } = await boot();
    await resources.tool({ action: "refresh" });
    state.now += 20_000;
    expect(await resources.tool({ action: "refresh" })).toBe("The report was read 20 s ago: it is not read again within a minute. It holds 3 live type(s).");
    expect(state.inputs).toHaveLength(1);
  });
});

describe("the report an agent reads", () => {
  it("a planet, one type, and the floor of three: a few, and no price", async () => {
    const { resources, state } = await boot();
    await resources.readNow();
    state.now += 5 * MIN;
    const naboo = await resources.tool({ action: "report", planet: "Naboo" });
    expect(naboo).toContain("Resources on naboo: 3 live type(s). Read 2026-12-16T12:00Z, 5 min ago. The game had last saved 4 min before that.");
    expect(naboo).toContain("Oxaxis  Kammris Iron (iron_kammris)  about 6.5 days left  RARE: top tenth of its class in quality 962\n    harvesters here: 14; on offer: 6 listings, 4 to 9.50 credits a unit, median 5.25");
    expect(naboo).toContain("Vendu  Nabooian Fiberplast (fiberplast_naboo)  about 12 days left  RARE: its class is found on one planet only\n    harvesters here: none saved; on offer: a few listings (fewer than 3 sellers: no prices are shown)");
    expect(naboo).toContain("Lowpet  Polymer (petrochem_inert_polymer)  about 1.5 days left  LEAVING");
    // one or two owners have every harvester on Tatooine: no number leaves the database
    expect(await resources.tool({ planet: "tatooine" })).toContain("harvesters here: a few; on offer: 6 listings");
    const type = await resources.tool({ action: "type", name: "oxaxis" });
    expect(type).toContain("attributes: decay resistance 900, quality 962 (top tenth), cold resistance 700");
    expect(type).toContain("harvesters running: naboo 14, tatooine a few");
    expect(await resources.tool({ action: "type", name: "Nosuch" })).toBe("No live type is named Nosuch. The report names the types of a planet: resources planet=<planet>.");
    await expect(resources.tool({ action: "report" })).rejects.toThrow(/planet: a planet as the game names it/);
    await expect(resources.tool({ action: "type", name: "x'; drop table players --" })).rejects.toThrow(/name: the type's name/);
    await expect(resources.tool({ action: "sql" })).rejects.toThrow(/action must be one of report, type, changes, refresh/);
    await expect(resources.tool({ action: "changes", days: 99 })).rejects.toThrow(/days: a whole number from 1 to 30/);
  });

  it("a type that ended between two readings, what followed it, and a price that moved", async () => {
    const { resources, state, store } = await boot();
    await resources.readNow();
    // seven days of the game's clock later: Oxaxis and Lowpet are gone, Quadrene has come, and Vendu has three sellers now
    state.now += 7 * 24 * 60 * MIN;
    state.game = { ...madeUpGame(), gameTime: GAME_TIME + 7 * 86_400, types: [VENDU, QUADRENE], harvesters: [], market: [[VENDU.id, "4", "2", "2.5", "3"]] };
    const text = await resources.tool({ action: "refresh" });
    expect(text).toBe(
      [
        "Read: 2 live type(s) on 2 planet(s), 0 harvester line(s), 1 type(s) on offer.",
        "Since the reading before:",
        "  Lowpet, a Polymer, ended on lok, naboo. Nothing has followed it yet.",
        "  Oxaxis, a Kammris Iron, ended on naboo, tatooine. Quadrene followed it.",
        "  Quadrene, a Kammris Iron, arrived on tatooine with about 13 days.",
      ].join("\n"),
    );
    expect(await resources.tool({ action: "changes", planet: "lok" })).toMatch(/^What changed on lok in the last 2 day\(s\), newest first:\n {2}2026-12-23T12:00Z {2}Lowpet, a Polymer, ended on lok, naboo\.[^\n]*$/);
    expect(await resources.tool({ planet: "naboo" })).not.toContain("Oxaxis");
    // the price doubles: a change, and a new point of the trend
    state.now += 15 * MIN;
    state.game = { ...state.game, market: [[VENDU.id, "4", "4", "4.5", "6"]] };
    expect(await resources.tool({ action: "refresh" })).toContain("The lowest asking price of Vendu, a Nabooian Fiberplast, rose from 2 to 4 credits a unit.");
    expect((await store.resourcePrices({ resource: "Vendu" })).map((p) => [p.lots, p.low])).toEqual([[null, undefined], [4, 2], [4, 4]]);
    expect(await resources.tool({ action: "type", name: "Vendu" })).toMatch(/lowest asking price at each change, oldest first: 12-23 12:00Z 2; 12-23 12:15Z 4$/);
    // what #171 will make headlines from is in the store, as data
    const kept = (await store.resourceChanges({ limit: 10 })).map((c) => JSON.parse(c.data) as Record<string, unknown>);
    expect(kept.find((c) => c.kind === "ended" && c.name === "Oxaxis")).toMatchObject({ class: "iron_kammris", label: "Kammris Iron", planets: ["naboo", "tatooine"], followed: ["Quadrene"] });
    expect(kept.find((c) => c.kind === "price")).toMatchObject({ name: "Vendu", from: 2, to: 4 });
    // and nothing is offered any more: the trend says so
    state.now += 15 * MIN;
    state.game = { ...state.game, market: [] };
    await resources.tool({ action: "refresh" });
    expect((await store.resourcePrices({ resource: "Vendu" })).at(-1)).toMatchObject({ lots: 0 });
  });

  it("marks the days as standing when the game did not save between two readings", async () => {
    const { resources, state } = await boot();
    await resources.readNow();
    state.now += 15 * MIN;
    state.game = { ...state.game, saveAge: 240 + 900 };
    await resources.readNow();
    const text = await resources.tool({ planet: "naboo" });
    expect(text).toContain("The game did not save between the last two readings: it may be down");
    expect(text).toContain("Oxaxis  Kammris Iron (iron_kammris)  about 6.5 days left");
  });

  it("lists the classes and the war regions from the game's own tables, and none when they cannot be read", async () => {
    const { resources, server, state } = await boot();
    expect(await resources.classes()).toEqual([
      { name: "iron_kammris", label: "Kammris Iron", planets: ["naboo", "tatooine", "lok"] },
      { name: "fiberplast_naboo", label: "Nabooian Fiberplast", planets: ["naboo"] },
      { name: "petrochem_inert_polymer", label: "Polymer", planets: ["naboo", "tatooine", "lok"] },
    ]);
    // each region with the name the game's own string file gives it; a category the file does not name has none
    expect(await server.warRegions()).toEqual([
      { name: "naboo_pvp", planet: "naboo", region: false },
      { name: "gcw_region_naboo_3", planet: "naboo", region: true, label: "Naboo Eastern Plains" },
    ]);
    const dark = await boot();
    dark.state.tables = false;
    expect(await dark.resources.classes()).toEqual([]);
    expect(await dark.server.warRegions()).toEqual([]);
    // the service started before its game (#454): the tables are there a moment later. An empty list is kept for a
    // few seconds, so that a page's calls do not each go to the game, and the first call after that reads them
    dark.state.tables = true;
    dark.state.now += TABLES_RETRY_MS / 2;
    expect(await dark.resources.classes()).toEqual([]);
    expect(await dark.server.warRegions()).toEqual([]);
    dark.state.now += TABLES_RETRY_MS / 2;
    expect(await dark.resources.classes()).toHaveLength(3);
    expect(await dark.server.warRegions()).toHaveLength(2);
    // read once, they are the day's: a game that goes away does not empty the lists
    dark.state.tables = false;
    dark.state.now += 6 * MIN;
    expect(await dark.resources.classes()).toHaveLength(3);
    expect(await dark.server.warRegions()).toHaveLength(2);
    expect(state.tables).toBe(true);
  });

  it("lists the war regions by id when the game's string file cannot be read or is not one, and asks for the names again", async () => {
    const byId = [
      { name: "naboo_pvp", planet: "naboo", region: false },
      { name: "gcw_region_naboo_3", planet: "naboo", region: true },
    ];
    const { server, state } = await boot();
    state.names = undefined;
    expect(await server.warRegions()).toEqual(byId);
    // not kept for the day: five minutes later the file is there, and the names with it
    state.names = WAR_NAMES;
    state.now += 4 * MIN;
    expect(await server.warRegions()).toEqual(byId);
    state.now += 2 * MIN;
    expect((await server.warRegions()).map((r) => r.label)).toEqual([undefined, "Naboo Eastern Plains"]);
    // a file that is not a string file names nothing, and breaks nothing
    const odd = await boot();
    odd.state.names = Buffer.from("not a string file").toString("base64");
    expect(await odd.server.warRegions()).toEqual(byId);
  });

  it("refuses a theme whose war rule names a region the game's table does not have, as it refuses an arc's (#499)", async () => {
    const storyFile = join(mkdtempSync(join(tmpdir(), "swg-war-theme-")), "stories.db");
    const { server, state } = await boot({ storyFile });
    const theme = (region: string) => ({ kind: "theme", title: `Held ${region}`, summary: "The front.", text: "The front moves.", data: { schedule: { until: { kind: "war", region, side: "rebel", share: 60 } } } });
    await expect(server.gm.draft(theme("gcw_region_naboo_99"))).rejects.toThrow(
      "the theme names something this game does not have. Nothing was saved.\n1. the theme is out of force on who holds gcw_region_naboo_99, and the game's war score table has no such region: pick one it lists (the region picker, or world action=gcw_status planet=<planet>)",
    );
    expect(await server.gm.draft(theme("gcw_region_naboo_3"))).toMatch(/^draft \S+ saved \(theme/);
    // the pages' check (the save route and the approval) asks the same
    expect(await server.gm.checkTheme({ kind: "theme", data: JSON.stringify(theme("gcw_region_naboo_99").data), starts: undefined, ends: undefined } as never)).toHaveLength(1);
    expect(await server.gm.checkTheme({ kind: "theme", data: JSON.stringify(theme("gcw_region_naboo_3").data), starts: undefined, ends: undefined } as never)).toEqual([]);
    // a table that cannot be read takes the region as written; the service reads who holds it, and an unknown is never true
    const dark = await boot({ storyFile: join(mkdtempSync(join(tmpdir(), "swg-war-theme-")), "stories.db") });
    dark.state.tables = false;
    expect(await dark.server.gm.draft(theme("gcw_region_naboo_99"))).toMatch(/^draft \S+ saved/);
    expect(state.tables).toBe(true);
  });

  it("stands without the game's resource tables: the class as the database names it, and rare not known", async () => {
    const { resources, state } = await boot();
    state.tables = false;
    await resources.readNow();
    expect(await resources.tool({ planet: "naboo" })).toContain("Oxaxis  iron_kammris (iron_kammris)  about 6.5 days left\n");
    expect((await resources.view()).classes).toBe(false);
  });
});

describe("the situation report", () => {
  it("gains two lines for the character's planet, and none when there is no report", async () => {
    const { server, resources } = await boot();
    const before = await server.gm.situation({ player: "kira" });
    expect(before).toContain("planet: naboo");
    expect(before).not.toContain("RESOURCES");
    await resources.readNow();
    expect(await server.gm.situation({ player: "kira" })).toContain(
      [
        "RESOURCES on naboo (read 2026-12-16T12:00Z; resources planet=naboo has the rest)",
        "rare and present: Oxaxis (Kammris Iron, quality in the top tenth); Vendu (Nabooian Fiberplast, found on this planet only)",
        "about to leave: Lowpet (Polymer, about 1.5 days)",
      ].join("\n"),
    );
  });
});

describe("a database that is not set or cannot be read", () => {
  it("not set: the report is off and says why, the timer does nothing, and situation still answers", async () => {
    const { server, resources, state } = await boot({ settings: { databaseContainer: undefined, dbConnect: undefined } });
    expect(resources.off()).toBe("databaseContainer is not set (the Docker container name of the Oracle database); dbConnect is not set (the sqlplus connect string inside the database container (user/password@localhost/FREEPDB1))");
    expect(await resources.on()).toBe(false);
    expect(await resources.tick()).toBeUndefined();
    expect(await resources.tool({ planet: "naboo" })).toMatch(/^The resource report is off: databaseContainer is not set .* Nothing else depends on it\.$/);
    expect(await resources.tool({ action: "refresh" })).toContain("The resource report is off");
    expect(await resources.view()).toMatchObject({ on: false, why: expect.stringContaining("databaseContainer is not set"), planets: [] });
    expect(state.inputs).toEqual([]);
    expect(await server.gm.situation({ player: "kira" })).toContain("planet: naboo");
  });

  it("never read: the page is hidden, the tool says why, and the timer tries again later, not every minute", async () => {
    const { resources, state } = await boot();
    expect(await resources.on()).toBe(true);
    state.sqlError = "ORA-12541: TNS:no listener";
    expect(await resources.tick()).toBeUndefined();
    expect(await resources.on()).toBe(false);
    expect(await resources.tool({ planet: "naboo" })).toBe("There is no reading yet: the last try failed (the game's database refused the reading (sqlplus exited 1): ORA-12541: TNS:no listener). resources action=refresh reads now.");
    await expect(resources.tool({ action: "refresh" })).rejects.toThrow(/sqlplus exited 1/);
    expect(await resources.view()).toMatchObject({ on: false, why: expect.stringContaining("ORA-12541") });
    const tries = state.inputs.length;
    state.now += MIN;
    await resources.tick();
    expect(state.inputs).toHaveLength(tries);
    state.sqlError = "";
    state.now += 5 * MIN;
    expect((await resources.tick())?.types).toHaveLength(3);
    expect(await resources.on()).toBe(true);
  });

  it("read before, unreadable now: the last reading stays with its age, and the answer says the last try failed", async () => {
    const { resources, state, store } = await boot();
    await resources.readNow();
    state.now += 20 * MIN;
    state.cut = true;
    expect(await resources.tick()).toBeUndefined();
    expect(await resources.on()).toBe(true);
    const text = await resources.tool({ planet: "naboo" });
    expect(text).toContain("Read 2026-12-16T12:00Z, 20 min ago.");
    expect(text).toContain("The last try to read again failed: the game's database answered only in part: the reading was cut short and is not kept");
    expect((await store.resourceReadings()).length).toBe(1);
    expect(await resources.view()).toMatchObject({ on: true, read: "2026-12-16T12:00:00.000Z", why: expect.stringContaining("cut short") });
  });

  it("no database container at all: the docker error is the reason, and nothing else fails", async () => {
    const { server, resources } = await boot({ noDatabase: true });
    expect(await resources.tick()).toBeUndefined();
    expect(resources.lastTry()).toMatchObject({ ok: false });
    expect(await resources.on()).toBe(false);
    expect(await server.gm.situation({ player: "kira" })).toContain("planet: naboo");
  });
});

describe("the page's view", () => {
  it("is by planet, with the trend of each type and what changed lately, and names nobody", async () => {
    const { resources, state } = await boot();
    await resources.readNow();
    state.now += 15 * MIN;
    state.game = { ...state.game, market: [[OXAXIS.id, "7", "8", "9", "9.5"]] };
    await resources.readNow();
    const view = await resources.view();
    expect(view).toMatchObject({ on: true, minutes: 15, read: "2026-12-16T12:15:00.000Z", gameTime: GAME_TIME, saveAge: 240, stands: true, classes: true });
    expect(view.planets.map((p) => [p.planet, p.types.map((t) => t.name)])).toEqual([
      ["lok", ["Lowpet"]],
      ["naboo", ["Lowpet", "Oxaxis", "Vendu"]],
      ["tatooine", ["Oxaxis"]],
    ]);
    expect(view.planets[1]?.types[1]).toMatchObject({ label: "Kammris Iron", daysLeft: 6.5, leaving: false, harvesters: { naboo: 14, tatooine: "a few" }, market: { lots: 7, low: 8 }, rare: { onePlanet: false, top: ["res_quality"] } });
    expect(view.trends.Oxaxis).toEqual([
      { ts: "2026-12-16T12:00:00.000Z", lots: 6, low: 4 },
      { ts: "2026-12-16T12:15:00.000Z", lots: 7, low: 8 },
    ]);
    expect(view.changes).toEqual([{ ts: "2026-12-16T12:15:00.000Z", kind: "price", text: "The lowest asking price of Oxaxis, a Kammris Iron, rose from 4 to 8 credits a unit." }]);
    expect(JSON.stringify(view)).not.toMatch(/owner|seller|creator/);
  });
});

describe("who holds the tool, and the crate that nobody but the developer is given", () => {
  it("resources is a read, held by the game master, the author, the narrator and the developer", () => {
    expect(changesSomething("resources", { action: "refresh" })).toBe(false);
    expect(MODES.filter((r) => holds(r, "resources")).map((r) => r.name)).toEqual(["developer", "gamemaster", "author", "narrator"]);
    for (const name of ["gamemaster", "author", "narrator"]) expect(holds(roleNamed(name)!, "sql")).toBe(false);
  });

  it("grant refuses a crate of a resource for every mode but the developer's, with the reason", async () => {
    const crate = { player: "testa", kind: "template", name: "object/resource_container/inorganic_minerals.iff", count: 1 };
    for (const role of MODES) {
      const why = await refusal(role, "grant", crate, { testCharacters: () => ["testa"], questItem: async () => true });
      if (role.name === "developer") expect(why).toBeUndefined();
      else expect(why).toBe(`${CRATE_REFUSAL}: a template under object/resource_container/ is a crate of a resource, and no approval changes that`);
    }
    expect(CRATE_REFUSAL).toBe("the game master does not add resources to the economy");
    // any other object is still QA's to give to a test character
    expect(await refusal(roleNamed("qa")!, "grant", { ...crate, name: "object/tangible/food/bread.iff" }, { testCharacters: () => ["testa"] })).toBeUndefined();
  });

  it("the refusal comes before the tool: nothing reaches the game, for QA on a test character and for support with a quest item's name", async () => {
    const { settings, docker, clock, state } = await boot({ settings: { testCharacters: ["Testa"] } });
    const options: McpOptions = { name: "test", version: "0.0.0", instructions: "", role: "developer", tools: createTools(settings, docker, clock) };
    const context = { testCharacters: () => ["testa"], questItem: async () => true };
    const crate = { player: "testa", kind: "template", name: "object/resource_container/energy_gas.iff" };
    // the Game Master holds grant since #510: a crate is refused to it as to every role but the developer
    for (const role of ["qa", "support", "gamemaster"]) {
      const out = await runTool(roleOptions(options, roleNamed(role)!, context), "grant", crate, { id: "1", client: "test" });
      expect(out.text).toBe(`error: ${CRATE_REFUSAL}: a template under object/resource_container/ is a crate of a resource, and no approval changes that`);
    }
    expect(state.bridge).toEqual([]);
    // the game master reads the report through the same service
    const gm = roleOptions(options, roleNamed("gamemaster")!, context);
    await runTool(options, "resources", { action: "refresh" }, { id: "3", client: "test" });
    expect((await runTool(gm, "resources", { planet: "naboo" }, { id: "4", client: "test" })).text).toContain("Resources on naboo: 3 live type(s).");
    expect(gm.tools.find((t) => t.name === "resources")?.description).toContain("name nobody");
  });
});

describe("the news from the resource report (issue #171)", () => {
  it("a reading writes the headlines of what changed, once, for the planets' editions; a character that answers is told the prices", async () => {
    const { server, resources, state, store } = await boot();
    await resources.readNow();
    // a first reading is not news
    expect(await store.listNews()).toEqual([]);
    expect(await resources.voice("naboo", "What is Oxaxis going for?")).toEqual([
      "What the surveyors and the bazaar say on naboo (as of 2026-12-16 12:00 UTC; asking prices across the galaxy, nobody's sales):",
      "- Oxaxis, a Kammris Iron: of rare quality (quality), about 7 days left; on offer from 4 to 9.50 credits a unit (6 lots, middle price 5.25).",
      "- Lowpet, a Polymer: leaves within 2 days; nobody is selling it.",
    ]);

    state.now += 7 * 24 * 60 * MIN;
    state.game = { ...madeUpGame(), gameTime: GAME_TIME + 7 * 86_400, types: [VENDU, QUADRENE], harvesters: [], market: [[VENDU.id, "4", "2", "2.5", "3"]] };
    await resources.readNow();
    const news = await store.listNews();
    expect(news.map((h) => `${h.planet}: ${h.text}`).sort()).toEqual([
      "naboo: Oxaxis, a Kammris Iron, is gone from Naboo. Nothing has taken its place yet.",
      "tatooine: Oxaxis, a Kammris Iron, is gone from Tatooine. Quadrene has taken its place.",
      "tatooine: Quadrene, a Kammris Iron of rare quality, has been found on Tatooine.",
    ]);
    expect(news.every((h) => h.sourceKind === "resources")).toBe(true);
    // agents read it in the planet's edition
    expect(await server.gm.news({ planet: "tatooine" })).toContain("Quadrene, a Kammris Iron of rare quality, has been found on Tatooine.");

    // the game saved again and the price doubled: one headline, for a day; a reading that changes nothing writes nothing
    state.now += 15 * MIN;
    state.game = { ...state.game, gameTime: state.game.gameTime + 900, market: [[VENDU.id, "4", "4", "4.5", "6"]] };
    await resources.readNow();
    state.now += 15 * MIN;
    state.game = { ...state.game, gameTime: state.game.gameTime + 900 };
    await resources.readNow();
    // a reading the game did not save before (it may be down) writes nothing, whatever moved
    state.now += 15 * MIN;
    state.game = { ...state.game, market: [[VENDU.id, "4", "9", "9", "9"]] };
    await resources.readNow();
    const price = (await store.listNews()).filter((h) => h.text.startsWith("Vendu"));
    expect(price.map((h) => `${h.planet} ${h.expires}: ${h.text}`)).toEqual(["naboo 2026-12-24T12:15:00.000Z: Vendu, a Nabooian Fiberplast, is offered from 4 credits a unit, up from 2."]);
    // a character asked about it quotes the newest asking prices
    expect(await resources.voice("naboo", "Vendu?")).toContain("- Vendu, a Nabooian Fiberplast: about 5 days left; on offer from 9 to 9 credits a unit (4 lots, middle price 9).");
  });
});
