import { describe, expect, it } from "vitest";
import { sideOf, whoInInspect, whoInSituation } from "./who.js";

// The lines are the bridge's own (gm_bridge_player.java, doSituation and doInspect), with made-up values.
const report = (character: string[]) => ["WHERE", "planet: tatooine", "position: 3470 -4850, day", "WAR", "galaxy: 50% Imperial", "CHARACTER", "name: Kira", ...character, "group: alone", "now: idle", "NEARBY (within 32 m)", "player: Tobin, Medic 20, Imperial (combatant), 9 m"].join("\n");

describe("a character's side and level, from what the bridge already says (#496)", () => {
  it("reads a faction word as a side; on leave and no faction are neutral", () => {
    expect(sideOf("Rebel")).toBe("rebel");
    expect(sideOf("Rebel (special forces)")).toBe("rebel");
    expect(sideOf("Imperial (combatant), war rank 4")).toBe("imperial");
    expect(sideOf("on leave")).toBe("neutral");
    expect(sideOf("on leave, war rank 2")).toBe("neutral");
    expect(sideOf("neutral")).toBe("neutral");
    // inspect prints the game's "no faction" as Java writes it
    expect(sideOf("null")).toBe("neutral");
  });

  it("does not guess: a word it does not know, or none, is not a side", () => {
    for (const word of [undefined, "", "Hutt", "jabba", "(war: could not be read)"]) expect(sideOf(word)).toBeUndefined();
  });

  it("reads the character's own lines of a situation report, never a bystander's", () => {
    expect(whoInSituation(report(["profession: Smuggler (smuggler_1a), level 34", "species: human, female", "faction: Rebel (combatant), war rank 3"]))).toEqual({ side: "rebel", level: 34 });
    expect(whoInSituation(report(["profession: none (), level 1", "faction: neutral"]))).toEqual({ side: "neutral", level: 1 });
    expect(whoInSituation(report(["profession: Medic (medic_1a), level 90", "faction: on leave"]))).toEqual({ side: "neutral", level: 90 });
    // the bystander is Imperial; the character's own part says nothing of a faction
    expect(whoInSituation(report(["profession: Medic (medic_1a), level 12"]))).toEqual({ level: 12 });
  });

  it("leaves out what the report does not give: a part that failed, or no CHARACTER part at all", () => {
    expect(whoInSituation("WHERE\nplanet: tatooine\nposition: 3470 -4850, day\nNEARBY (within 32 m)\nplayers: none")).toEqual({});
    expect(whoInSituation(report(["(character: could not be read: java.lang.NullPointerException)"]))).toEqual({});
    expect(whoInSituation(report(["profession: Smuggler (smuggler_1a), level 0", "faction: Hutt"]))).toEqual({});
    expect(whoInSituation("")).toEqual({});
  });

  it("reads an inspect reply", () => {
    expect(whoInInspect("level=34 profession=smuggler_1a faction=Rebel scene=tatooine x=1 y=2 z=3")).toEqual({ side: "rebel", level: 34 });
    expect(whoInInspect("level=7 profession=medic_1a faction=null scene=naboo")).toEqual({ side: "neutral", level: 7 });
    expect(whoInInspect("level=7 profession=medic_1a faction=neutral")).toEqual({ side: "neutral", level: 7 });
    expect(whoInInspect("profession=medic_1a adminLevel=7")).toEqual({});
    expect(whoInInspect("level=200 faction=Hutt")).toEqual({});
  });
});
