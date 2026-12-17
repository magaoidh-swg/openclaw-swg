// The Conversations section's rules (apps/web/src/lib/sessions.ts).
import { describe, expect, it } from "vitest";
import { lineLabel, sizeWords } from "../../apps/web/src/lib/sessions.ts";

describe("the Conversations section of a character's page", () => {
  it("labels each line of a kept conversation", () => {
    expect(lineLabel({ role: "user", kind: "said" })).toBe("The player");
    expect(lineLabel({ role: "assistant", kind: "said" })).toBe("The name");
    expect(lineLabel({ role: "assistant", kind: "tool" })).toBe("A tool call");
    expect(lineLabel({ role: "user", kind: "result" })).toBe("What it answered");
    expect(lineLabel({ role: "assistant", kind: "summary" })).toBe("Summary of earlier turns");
  });

  it("says how large one is", () => {
    expect(sizeWords(812)).toBe("812 bytes");
    expect(sizeWords(14 * 1024)).toBe("14 KB");
    expect(sizeWords(1.25 * 1024 * 1024)).toBe("1.3 MB");
  });
});
