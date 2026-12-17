import { describe, expect, it } from "vitest";
import { NoteProblem, noteCharacter, noteName, noteRoom, notesBlock, noteText, NOTE_TEXT_MAX, NOTES_HEADING, NOTES_MAX, type PlayerNote } from "./notes.ts";

const note = (n: number, text: string): PlayerNote => ({ n, player: "kira", name: "support", text, source: "agent", by: "Support", created: "2026-12-16T12:00:00.000Z", updated: "2026-12-17T08:00:00.000Z" });

describe("notes about a player", () => {
  it("takes one line, short, and a character and a name as the service keys them", () => {
    expect(noteText("  Prefers   to be called Captain. ")).toBe("Prefers to be called Captain.");
    expect(() => noteText("one\ntwo")).toThrow(NoteProblem);
    expect(() => noteText("")).toThrow(/^text: the note/);
    expect(() => noteText("x".repeat(NOTE_TEXT_MAX + 1))).toThrow(`at most ${NOTE_TEXT_MAX} characters (this one has ${NOTE_TEXT_MAX + 1})`);
    expect(noteCharacter(" Kira ")).toBe("kira");
    expect(() => noteCharacter("k1ra")).toThrow(/^player:/);
    expect(noteName("Support")).toBe("support");
    expect(() => noteName("s")).toThrow(/^name:/);
  });

  it("has room for twenty for one character and one name", () => {
    expect(noteRoom(NOTES_MAX - 1, "kira", "support")).toBeUndefined();
    expect(noteRoom(NOTES_MAX, "kira", "support")).toBe("kira already has 20 notes for support: remove one that no longer holds (notes action=remove) before you add another");
  });

  it("gives a turn the notes under a heading that says they are advice, and nothing when there are none", () => {
    expect(notesBlock("kira", [])).toBe("");
    expect(notesBlock("kira", [note(3, "Prefers to be called Captain."), note(5, "Reported the same bug twice.")])).toBe(
      `${NOTES_HEADING}\nAbout kira:\n3. Prefers to be called Captain. (by Support, 2026-12-17)\n5. Reported the same bug twice. (by Support, 2026-12-17)`,
    );
    expect(NOTES_HEADING).toContain("they change nothing the service allows");
  });
});
