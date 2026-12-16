// The ground's rules (ground.ts): the bridge verb resource's reply, the query for players'
// structures, and how far a world change keeps from them. The whole path, with the made-up game
// and its database, is in drivers/swg-source/story.test.ts ("the ground").
import { describe, expect, it } from "vitest";
import { clearanceText, clearOf, densityWords, nearestStructure, parseResourceReply, parseStructures, percent, STRUCTURE_CLEAR_M, STRUCTURE_MARGIN, STRUCTURE_MOVE_MAX, structureQuery, structureScript } from "./ground.ts";

describe("the bridge verb resource's reply", () => {
  it("reads density and richest, and nothing else", () => {
    expect(parseResourceReply("type=Oxaxis scene=tatooine x=1200 z=-800 density=0.912 step=25")).toEqual({ type: "Oxaxis", planet: "tatooine", x: 1200, z: -800, density: 0.912, step: 25 });
    expect(parseResourceReply("type=Oxaxis scene=naboo x=-5 z=7 density=0.000")).toEqual({ type: "Oxaxis", planet: "naboo", x: -5, z: 7, density: 0 });
    expect(parseResourceReply("accepted")).toBeUndefined();
    expect(parseResourceReply("type=Oxaxis scene=naboo x=1 z=2 density=1.5")).toBeUndefined();
    expect(parseResourceReply("type=O;x scene=naboo x=1 z=2 density=0.5")).toBeUndefined();
  });

  it("says what a density means with the game's own thresholds for sampling by hand", () => {
    expect(densityWords(0)).toMatch(/^none/);
    expect(densityWords(0.08)).toBe("too thin to sample by hand");
    expect(densityWords(0.25)).toMatch(/^thin/);
    expect(densityWords(0.5)).toBe("fair");
    expect(densityWords(0.912)).toBe("rich");
    expect(percent(0.912)).toBe("91 %");
  });
});

describe("players' structures", () => {
  it("the query takes a planet's name and nothing else, and selects no owner", () => {
    expect(structureQuery("tatooine")).toContain("o.scene_id = 'tatooine'");
    const selected = structureQuery("tatooine").split(" from ")[0] ?? "";
    expect(selected).toContain("round(o.x)");
    expect(selected).not.toMatch(/owner|name|creator/);
    expect(() => structureQuery("x' or 1=1 --")).toThrow(/not a planet/);
    expect(structureScript("naboo")).toMatch(/^set heading off[^\n]*\nwhenever sqlerror exit 1\nset transaction read only;\nselect 'S\|'[^\n]*;\nselect 'E\|' from dual;\nrollback;\nexit\n$/);
  });

  it("reads the rows, and refuses an answer that was cut short", () => {
    expect(parseStructures("\nS|1210|-790|i\nS|1150|-820|b\nE|\n")).toEqual([
      { x: 1210, z: -790, building: false },
      { x: 1150, z: -820, building: true },
    ]);
    expect(parseStructures("E|\n")).toEqual([]);
    expect(() => parseStructures("S|1|2|i\n")).toThrow(/cut short/);
  });

  it("a point far enough is used; one too near moves to the nearest ring with room, keeping the margin", () => {
    const near = [
      { x: 1210, z: -790, building: false },
      { x: 1150, z: -820, building: true },
    ];
    expect(clearOf(1200, -500, near, STRUCTURE_CLEAR_M.npc)).toEqual({ state: "clear", x: 1200, z: -500 });
    const c = clearOf(1200, -800, near, STRUCTURE_CLEAR_M.npc);
    expect(c.state).toBe("moved");
    if (c.state !== "moved") return;
    expect(nearestStructure(c.x, c.z, near)).toBeGreaterThanOrEqual(STRUCTURE_CLEAR_M.npc + STRUCTURE_MARGIN);
    expect(c.metres).toBeLessThanOrEqual(STRUCTURE_MOVE_MAX);
    expect(c.metres % 25).toBe(0);
    // an object keeps a smaller distance, so it moves less
    const o = clearOf(1200, -800, near, STRUCTURE_CLEAR_M.object);
    expect(o.state === "moved" && o.metres).toBeLessThan(c.metres);
    // the line says the change moved, never where a structure stands or how many
    const text = clearanceText(c, STRUCTURE_CLEAR_M.npc, "tatooine");
    expect(text).toMatch(/^moved \d+ m [a-z-]+ from 1200, -800 to -?\d+, -?\d+, to keep 150 m from players' structures$/);
    expect(text).not.toMatch(/1210|1150|-790|-820|two|2 /);
  });

  it("a field of structures with no room within reach refuses", () => {
    const field = [];
    for (let x = -800; x <= 800; x += 100) for (let z = -800; z <= 800; z += 100) field.push({ x, z, building: false });
    const c = clearOf(0, 0, field, STRUCTURE_CLEAR_M.npc);
    expect(c).toEqual({ state: "none", x: 0, z: 0 });
    expect(clearanceText(c, 150, "naboo")).toBe("0, 0 on naboo is within 150 m of players' structures, and no point within 500 m keeps clear of them: pick a place away from players' houses and harvesters");
  });

  it("never leaves the planet's ground", () => {
    const c = clearOf(7950, 7950, [{ x: 7960, z: 7960, building: true }], 150);
    expect(c.state).toBe("moved");
    if (c.state === "moved") expect(Math.max(Math.abs(c.x), Math.abs(c.z))).toBeLessThanOrEqual(7900);
  });
});
