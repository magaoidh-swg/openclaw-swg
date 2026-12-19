// Feedback (issue #144): what a person may send, and the copy of the subject it keeps.
import { describe, expect, it } from "vitest";
import { approvalContext, argLines, checkFeedback, FEEDBACK_CONTEXT_MAX, FeedbackProblem, pauseWhy, storyContext, studioContext, ticketContext } from "./feedback.ts";
import type { Approval, Story } from "./store.ts";
import type { Ticket } from "./ticket.ts";

describe("feedback", () => {
  it("is good, not good, or should have asked, with words unless it is good", () => {
    expect(checkFeedback({ kind: "ticket", subject: 41, verdict: "good" })).toEqual({ kind: "ticket", subject: "41", verdict: "good", text: "" });
    expect(checkFeedback({ kind: "approval", subject: "7", verdict: "should_have_asked", text: " It placed a camp on a road. " })).toMatchObject({ text: "It placed a camp on a road." });
    const refused = (b: Record<string, unknown>) => {
      try {
        checkFeedback(b);
        return "";
      } catch (e) {
        return e instanceof FeedbackProblem ? e.message : String(e);
      }
    };
    expect(refused({ kind: "tell", subject: "1", verdict: "good" })).toMatch(/^kind: what it is about/);
    expect(checkFeedback({ kind: "turn", subject: 12, verdict: "good" })).toMatchObject({ kind: "turn", subject: "12" });
    expect(refused({ kind: "turn", subject: "x", verdict: "good" })).toBe("subject: the turn's id");
    expect(refused({ kind: "story", subject: "Bad Id!", verdict: "good" })).toBe("subject: the story's id");
    expect(checkFeedback({ kind: "story", subject: "a".repeat(60), verdict: "good" }).subject).toHaveLength(60);
    expect(refused({ kind: "story", subject: "a".repeat(61), verdict: "good" })).toBe("subject: the story's id");
    expect(refused({ kind: "ticket", subject: "4", verdict: "not_good" })).toMatch(/say what was not good/);
    expect(refused({ kind: "ticket", subject: "4", verdict: "should_have_asked", text: "x" })).toBe("should have asked is for a call that ran without asking");
    expect(refused({ kind: "ticket", subject: "4", verdict: "bad" })).toMatch(/^verdict/);
    expect(refused({ kind: "ticket", subject: "4", verdict: "not_good", text: "x".repeat(1001) })).toMatch(/at most 1,000/);
    expect(checkFeedback({ kind: "studio_turn", subject: `${"a".repeat(32)}:12`, verdict: "good" }).subject).toBe(`${"a".repeat(32)}:12`);
  });

  it("keeps a copy of what it is about: a ticket, a story, a call, a Studio reply", () => {
    const t = { id: 41, player: "kira", words: "I lost the datapad.", state: "closed", closedAs: "fixed", role: "support", plan: JSON.stringify([{ tool: "grant", args: { player: "kira", name: "datapad" } }]), fixed: true, summary: "Given back once." } as unknown as Ticket;
    const tc = ticketContext(t);
    expect(tc).toContain("TICKET 41, for kira, closed (fixed)");
    expect(tc).toContain("THE PLAYER'S WORDS\nI lost the datapad.");
    expect(tc).toContain("THE PLAN\n1. grant player: kira, name: datapad");
    expect(tc).toContain("THE PLAYER'S ANSWER\nfixed");
    expect(tc).toContain("SUMMARY\nGiven back once.");
    const s = { id: "the-well-0000", player: "kira", title: "The Well", status: "closed", result: "done", brief: "Find the well.", archived: false, created: "", updated: "" } as Story;
    expect(storyContext(s, [{ ts: "2026-12-16T12:05:00.000Z", kind: "note", text: "She spared the raider." }])).toContain('STORY the-well-0000 "The Well", for kira, closed (done)\n\nBRIEF\nFind the well.\n\nLAST NOTES\n2026-12-16 12:05 [note] She spared the raider.');
    const a = { id: 7, role: "gamemaster", agentName: "Game master", tool: "world", args: JSON.stringify({ action: "place", planet: "tatooine", x: 60 }), reason: "a world change", state: "done", how: "autonomy", result: "placed w-1" } as unknown as Approval;
    expect(approvalContext(a)).toBe("CALL 7: world, made by Game master (the gamemaster mode), ran without asking\n\nITS ARGUMENTS\naction: place\nplanet: tatooine\nx: 60\n\nWHAT WOULD HAVE MADE IT WAIT\na world change\n\nWHAT IT ANSWERED\nplaced w-1");
    expect(studioContext("A story about a well.", "x".repeat(20_000)).length).toBeLessThanOrEqual(FEEDBACK_CONTEXT_MAX);
    expect(studioContext("", "")).toBe("");
    expect(argLines("not json")).toBe("not json");
    expect(pauseWhy({ n: 3, text: "on a road" }, { id: 7, tool: "world" })).toBe("should have asked: feedback 3 on call 7 (world): on a road");
  });
});
