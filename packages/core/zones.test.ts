// Zones that come and go (zones.ts): what changed between two looks at the game, the mark that
// tells a zone's own restart, the one wording, and the table a page shows.
import { describe, expect, it } from "vitest";
import { cannotReadNow, createZones, isWaiting, notPlacedYet, parseOff, placedIn, sameGame, step, switchedOff, waitingFor, waitSentence, zoneLines, zoneMark, zoneTable, type ZoneChange, type ZoneRow } from "./zones.ts";

const T0 = "2026-12-16T12:00:00.000Z";
const T1 = "2026-12-16T12:01:00.000Z";
const BOOT = "2026-12-16T06:00:00Z";
const rows = (zones: Record<string, string | string[]>): ZoneRow[] => Object.entries(zones).flatMap(([scene, pids]) => [pids].flat().map((pid) => ({ scene, pid })));

describe("what changed between two looks", () => {
  it("a zone comes up, goes away, and is started again as another process", () => {
    const first = step(new Map(), undefined, BOOT, rows({ naboo: "10", tatooine: "13", database: "4" }), T0);
    expect(first.changes).toEqual([{ kind: "game_up" }, { kind: "up", zone: "naboo" }, { kind: "up", zone: "tatooine" }]);
    expect([...first.zones.keys()]).toEqual(["naboo", "tatooine"]);
    expect(first.zones.get("naboo")).toMatchObject({ up: true, pids: ["10"], mark: `${BOOT}#10`, since: T0, lastUp: T0 });

    // nothing changed: no change is told, and `since` stays
    const same = step(first.zones, BOOT, BOOT, rows({ naboo: "10", tatooine: "13" }), T1);
    expect(same.changes).toEqual([]);
    expect(same.zones.get("naboo")).toMatchObject({ since: T0, lastUp: T1 });

    // naboo is gone: down, with when it went and when it was last seen
    const gone = step(first.zones, BOOT, BOOT, rows({ tatooine: "13" }), T1);
    expect(gone.changes).toEqual([{ kind: "down", zone: "naboo" }]);
    expect(gone.zones.get("naboo")).toEqual({ zone: "naboo", up: false, pids: [], since: T1, lastUp: T0, wentDown: T1 });

    // back, as a new process
    const back = step(gone.zones, BOOT, BOOT, rows({ naboo: "21", tatooine: "13" }), T1);
    expect(back.changes).toEqual([{ kind: "up", zone: "naboo" }]);
    expect(back.zones.get("naboo")?.mark).toBe(`${BOOT}#21`);

    // started again between two looks: it was never seen down, and its number says so
    const again = step(first.zones, BOOT, BOOT, rows({ naboo: "21", tatooine: "13" }), T1);
    expect(again.changes).toEqual([{ kind: "restarted", zone: "naboo" }]);
    expect(again.zones.get("naboo")).toMatchObject({ up: true, mark: `${BOOT}#21`, since: T1, wentDown: T1 });
  });

  it("the whole game going down and coming back is said once, not for every zone", () => {
    const up = step(new Map(), undefined, BOOT, rows({ naboo: "10", tatooine: "13" }), T0);
    const down = step(up.zones, BOOT, undefined, undefined, T1);
    expect(down.changes).toEqual([{ kind: "game_down" }]);
    expect([...down.zones.values()].map((z) => z.up)).toEqual([false, false]);
    const later = "2026-12-16T09:00:00Z";
    const back = step(down.zones, undefined, later, rows({ tatooine: "5" }), T1);
    expect(back.changes).toEqual([{ kind: "game_up" }, { kind: "up", zone: "tatooine" }]);
    expect(back.zones.get("naboo")?.up).toBe(false);
  });

  it("a busy planet has more than one process: losing one of them is a restart of the zone", () => {
    const up = step(new Map(), undefined, BOOT, rows({ tatooine: ["13", "14"] }), T0);
    expect(up.zones.get("tatooine")?.mark).toBe(`${BOOT}#13+14`);
    expect(step(up.zones, BOOT, BOOT, rows({ tatooine: ["14", "13"] }), T1).changes).toEqual([]);
    expect(step(up.zones, BOOT, BOOT, rows({ tatooine: ["13", "22"] }), T1).changes).toEqual([{ kind: "restarted", zone: "tatooine" }]);
  });
});

describe("the mark of a zone's run", () => {
  it("tells the same run, the same game, and a record made before zones were told apart", () => {
    expect(zoneMark(BOOT, ["13", "4", "110"])).toBe(`${BOOT}#4+13+110`);
    expect(zoneMark(BOOT, [])).toBe(BOOT);
    expect(sameGame(`${BOOT}#10`, `${BOOT}#21`)).toBe(true);
    expect(sameGame(`${BOOT}#10`, "2026-12-16T09:00:00Z#10")).toBe(false);
    expect(sameGame(undefined, BOOT)).toBe(false);
    expect(placedIn(`${BOOT}#10`, `${BOOT}#10`)).toBe(true);
    expect(placedIn(`${BOOT}#10`, `${BOOT}#21`)).toBe(false);
    // an older record names the game's start only: it is of this game, and whether it is still there is asked
    expect(placedIn(BOOT, `${BOOT}#21`)).toBe(true);
    expect(placedIn("2026-12-15T06:00:00Z", `${BOOT}#21`)).toBe(false);
    expect(placedIn(undefined, BOOT)).toBe(false);
  });
});

describe("the one wording", () => {
  it("is the same sentence for a tool that places, a tool that reads, and what waits", () => {
    expect(notPlacedYet("naboo")).toBe("naboo is not running now; it starts when a player travels there. Nothing was placed; it will be placed when it is up");
    expect(cannotReadNow("naboo")).toBe("naboo is not running now; it starts when a player travels there. It cannot be read now");
    expect(switchedOff("naboo")).toBe('naboo is switched off on this server (Zones, on the World page: "do not use"). Nothing is placed there');
    expect(waitSentence("naboo", "down")).toBe(notPlacedYet("naboo"));
    expect(waitSentence("naboo", "off")).toBe(switchedOff("naboo"));
    expect(waitingFor("naboo")).toBe("waiting for naboo");
    expect(waitingFor("naboo", "off")).toBe("waiting: naboo is switched off");
    expect([waitingFor("naboo"), waitingFor("naboo", "off"), "placed", "no game server runs naboo now", undefined].map(isWaiting)).toEqual([true, true, false, false, false]);
  });

  it("reads the switched-off list from what the store holds, whatever is in it", () => {
    expect(parseOff('["naboo","dungeon1","naboo","Not A Zone",7]')).toEqual(["dungeon1", "naboo"]);
    expect(parseOff(undefined)).toEqual([]);
    expect(parseOff("{")).toEqual([]);
  });
});

describe("the tracker", () => {
  function game() {
    const state: { boot: string | undefined; zones: Record<string, string>; fails: boolean; off: string[]; asked: number; now: number } = { boot: BOOT, zones: { naboo: "10", tatooine: "13" }, fails: false, off: [], asked: 0, now: Date.parse(T0) };
    const told: ZoneChange[][] = [];
    const zones = createZones({
      ask: async () => {
        state.asked += 1;
        if (state.fails) throw new Error("the console did not answer");
        return state.boot ? { boot: state.boot, rows: rows(state.zones) } : undefined;
      },
      off: async () => state.off,
      now: () => state.now,
    });
    zones.on((changes) => void told.push([...changes]));
    return { state, told, zones };
  }

  it("asks the game on demand, keeps the answer a few seconds, and tells what changed", async () => {
    const { state, told, zones } = game();
    const view = await zones.look();
    expect(view.up("naboo")).toBe(true);
    expect(view.up("dantooine")).toBe(false);
    expect(view.wait("dantooine")).toBe("down");
    expect(view.wait("naboo")).toBeUndefined();
    expect(view.wait(undefined)).toBeUndefined();
    expect(view.mark("naboo")).toBe(`${BOOT}#10`);
    // a zone that is not up has no run of its own: the game's start
    expect(view.mark("dantooine")).toBe(BOOT);
    expect(told).toEqual([[{ kind: "game_up" }, { kind: "up", zone: "naboo" }, { kind: "up", zone: "tatooine" }]]);
    delete state.zones.naboo;
    expect((await zones.look()).up("naboo")).toBe(true); // kept
    expect(state.asked).toBe(1);
    expect((await zones.look(true)).up("naboo")).toBe(false); // asked afresh
    state.now += 11_000;
    state.zones.naboo = "21";
    expect((await zones.look()).mark("naboo")).toBe(`${BOOT}#21`);
    expect(told.slice(1)).toEqual([[{ kind: "down", zone: "naboo" }], [{ kind: "up", zone: "naboo" }]]);
    expect(zones.last()?.zones.get("naboo")).toMatchObject({ up: true, wentDown: T0 });
  });

  it("a game that is up and does not answer changes nothing; a game that is down takes every zone with it", async () => {
    const { state, told, zones } = game();
    await zones.look();
    state.fails = true;
    const kept = await zones.look(true);
    expect(kept.up("naboo")).toBe(true);
    expect(told).toHaveLength(1);
    state.fails = false;
    state.boot = undefined;
    const down = await zones.look(true);
    expect(down.boot).toBeUndefined();
    expect(down.up("naboo")).toBe(false);
    expect(told[1]).toEqual([{ kind: "game_down" }]);
  });

  it("a zone a person switched off is not usable, up or not; a server that cannot ask takes every zone to be up", async () => {
    const { state, zones } = game();
    state.off = ["naboo", "dantooine"];
    const view = await zones.look();
    expect(view.usable("naboo")).toBe(false);
    expect(view.wait("naboo")).toBe("off");
    expect(view.wait("dantooine")).toBe("off");
    expect(view.usable("tatooine")).toBe(true);
    const blind = await createZones({ off: async () => ["naboo"], now: () => 0 }).look();
    expect(blind.known).toBe(false);
    expect(blind.up("anything")).toBe(true);
    expect(blind.wait("tatooine")).toBeUndefined();
    expect(blind.wait("naboo")).toBe("off");
    expect(zoneLines(blind)).toEqual(["zones: this server cannot ask which zones run"]);
  });

  it("says which zones are up in lines for an agent", async () => {
    const { state, zones } = game();
    state.off = ["rori"];
    expect(zoneLines(await zones.look(), ["naboo", "tatooine", "dantooine", "rori"])).toEqual([
      "zones up: naboo, tatooine",
      "zones not running now: dantooine (one starts when a player travels there; what is for it waits and is placed when it is up)",
      "zones switched off (do not use): rori",
    ]);
    state.boot = undefined;
    expect(zoneLines(await zones.look(true))).toEqual(["zones: the game is not up"]);
  });
});

describe("the table a page shows", () => {
  it("lists every zone the service knows of, with its state and what waits for it", async () => {
    const zones = createZones({ ask: async () => ({ boot: BOOT, rows: rows({ naboo: "10", space_naboo: "11" }) }), off: async () => ["rori"], now: () => Date.parse(T0) });
    const waiting = new Map([["dantooine", { changes: 2, arcs: ["the-fair-0000"], stories: ["a-letter-0000"] }]]);
    const table = zoneTable(await zones.look(), ["rori"], ["naboo", "tatooine", "rori"], waiting);
    expect(table.map((z) => `${z.zone} ${z.state}${z.ground ? " ground" : ""}`)).toEqual(["dantooine down", "naboo up ground", "rori off ground", "space_naboo up", "tatooine down ground"]);
    expect(table.find((z) => z.zone === "naboo")).toMatchObject({ up: true, use: true, processes: 1, since: T0, lastUp: T0 });
    expect(table.find((z) => z.zone === "dantooine")?.waiting).toEqual({ changes: 2, arcs: ["the-fair-0000"], stories: ["a-letter-0000"] });
    expect(table.find((z) => z.zone === "rori")).toMatchObject({ use: false, up: false });
    // no game to ask: nothing is known about what runs, and the switches are still shown
    const blind = zoneTable(undefined, ["rori"], ["naboo", "rori"], new Map());
    expect(blind.map((z) => `${z.zone} ${z.state} ${z.up}`)).toEqual(["naboo unknown undefined", "rori off undefined"]);
  });
});

