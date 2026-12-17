// The Zones card's rules (apps/web/src/lib/zones.ts): a zone's state in plain words, since when,
// what waits for it, and the order of the list. And that the page reads "waiting" the way the
// service writes it.
import { describe, expect, it } from "vitest";
import { stepWaits, waitingCount, waitingText, waitsForZone, ZONE_STATES, zoneOrder, zoneSince, zoneTitle, type ZoneLine } from "../../apps/web/src/lib/zones.ts";
import { waitingFor } from "../core/zones.ts";

const zone = (z: Partial<ZoneLine> & { zone: string }): ZoneLine => ({ state: "up", up: true, use: true, ground: true, processes: 1, waiting: { changes: 0, arcs: [], stories: [] }, ...z });
const ago = (ts: string) => `<${ts}>`;

describe("a zone in plain words", () => {
  it("has a label and a sentence for every state", () => {
    expect(Object.keys(ZONE_STATES).sort()).toEqual(["down", "off", "unknown", "up"]);
    for (const s of Object.values(ZONE_STATES)) expect(s.about.length).toBeGreaterThan(10);
    expect(zoneTitle("space_naboo")).toBe("Space naboo");
  });

  it("says since when it is up, when it went away, or that it was never seen", () => {
    expect(zoneSince(zone({ zone: "naboo", since: "t1" }), ago)).toBe("up since <t1>");
    expect(zoneSince(zone({ zone: "naboo", since: "t2", wentDown: "t1" }), ago)).toBe("up since <t2> (it was away until then)");
    expect(zoneSince(zone({ zone: "naboo", state: "down", up: false, wentDown: "t1" }), ago)).toBe("went away <t1>");
    expect(zoneSince(zone({ zone: "naboo", state: "down", up: false }), ago)).toBe("not seen up since this application started");
    expect(zoneSince(zone({ zone: "naboo", state: "unknown", up: undefined }), ago)).toBe("");
  });

  it("counts what waits, and puts the zones something waits for first", () => {
    const waits = zone({ zone: "tatooine", state: "down", up: false, waiting: { changes: 2, arcs: ["a"], stories: ["s"] } });
    expect(waitingCount(waits)).toBe(3);
    expect(waitingText(waits)).toBe("2 world changes, 1 story");
    expect(waitingText(zone({ zone: "x", waiting: { changes: 1, arcs: [], stories: ["a", "b"] } }))).toBe("1 world change, 2 stories");
    expect(waitingText(zone({ zone: "naboo" }))).toBe("");
    expect(zoneOrder([zone({ zone: "space_naboo", ground: false }), zone({ zone: "naboo" }), waits, zone({ zone: "corellia" })]).map((z) => z.zone)).toEqual(["tatooine", "corellia", "naboo", "space_naboo"]);
  });

  it("reads a waiting world change the way the service writes it", () => {
    expect(waitsForZone(waitingFor("naboo"))).toBe(true);
    expect(waitsForZone(waitingFor("naboo", "off"))).toBe(true);
    expect(waitsForZone("placed")).toBe(false);
    expect(waitsForZone(undefined)).toBe(false);
    expect(stepWaits({ zone: "naboo", why: "down" })).toContain("Naboo, which is not running now");
    expect(stepWaits({ zone: "naboo", why: "off" })).toContain("switched off on this server");
  });
});
