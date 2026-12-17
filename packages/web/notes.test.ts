// The Players section's rules (apps/web/src/lib/notes.ts), held to the service's numbers.
import { describe, expect, it } from "vitest";
import { byCharacter, characterKey, NOTE_LIMITS, notesLine } from "../../apps/web/src/lib/notes.ts";
import { noteCharacter, NOTE_TEXT_MAX, NOTES_MAX } from "../core/notes.ts";

describe("the notes about players on the Characters page", () => {
  it("shows the limits the service holds", () => {
    expect(NOTE_LIMITS).toEqual({ text: NOTE_TEXT_MAX, perName: NOTES_MAX });
  });

  it("groups notes by character and then by name, A to Z, oldest first", () => {
    const groups = byCharacter([
      { n: 4, player: "tobin", name: "support" },
      { n: 3, player: "kira", name: "support" },
      { n: 1, player: "kira", name: "support" },
      { n: 2, player: "kira", name: "gm" },
    ]);
    expect(groups.map((g) => [g.player, g.names.map((x) => [x.name, x.notes.map((n) => n.n)])])).toEqual([
      ["kira", [["gm", [2]], ["support", [1, 3]]]],
      ["tobin", [["support", [4]]]],
    ]);
  });

  it("keys a character as the service does, and says how full a name's notes are", () => {
    expect(characterKey(" Kira ")).toBe(noteCharacter(" Kira "));
    expect(characterKey("k1ra")).toBeUndefined();
    expect(notesLine(1, "Support")).toBe("1 of 20: the next conversation with Support starts with it.");
    expect(notesLine(3, "Support")).toBe("3 of 20: the next conversation with Support starts with them.");
  });
});
