// The Feedback page's rules (apps/web/src/lib/feedback.ts).
import { describe, expect, it } from "vitest";
import { aboutWords, subjectLink, subjectWords, VERDICT_WORDS } from "../../apps/web/src/lib/feedback.ts";
import { FEEDBACK_KINDS, VERDICTS } from "../core/feedback.ts";

describe("the Feedback page", () => {
  it("names each subject and links to where it is shown", () => {
    expect(subjectWords("ticket", "41")).toBe("ticket 41");
    expect(subjectWords("approval", "7")).toBe("call 7");
    expect(subjectWords("story", "the-well-0000")).toBe("the story the-well-0000");
    expect(subjectWords("studio_turn", `${"a".repeat(32)}:4`)).toBe("a reply of the Writer");
    expect(subjectLink("ticket", "41")).toBe("/tickets/41");
    expect(subjectWords("turn", "12")).toBe("turn 12");
    expect(subjectLink("turn", "12")).toBe("/turns#turn-12");
    expect(subjectLink("studio_turn", `${"a".repeat(32)}:4`)).toBe(`/author/${"a".repeat(32)}`);
    // every kind and every verdict the service takes has its words here
    for (const k of FEEDBACK_KINDS) expect(subjectLink(k, "1")).toBeDefined();
    for (const v of VERDICTS) expect(VERDICT_WORDS[v]).toBeDefined();
    // the list's select "About" has words for each kind, never the kind's own name
    expect(aboutWords("approval")).toBe("a call an agent made");
    for (const k of FEEDBACK_KINDS) expect(aboutWords(k)).not.toBe(k);
  });
});
