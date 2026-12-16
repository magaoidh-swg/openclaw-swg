// Prompts on a page (issue #144): the rules of a version and of the live pointer.
import { describe, expect, it } from "vitest";
import { checkBase, checkPromptText, checkWhy, isSlot, liveKey, liveOf, liveText, PROMPT_TEXT_MAX, promptHash, PromptProblem } from "./prompts.ts";
import { openStore } from "./store.ts";

describe("a prompt version", () => {
  it("is plain text, not empty, not too long", () => {
    expect(checkPromptText("Write every story as a ballad.\r\nKeep it short.  \n\n")).toBe("Write every story as a ballad.\nKeep it short.");
    expect(() => checkPromptText("   ")).toThrow(/cannot be empty.*Back to the built-in one/);
    expect(() => checkPromptText(5)).toThrow(PromptProblem);
    expect(() => checkPromptText("x".repeat(PROMPT_TEXT_MAX + 1))).toThrow(/at most 8,000 characters \(this one has 8,001\)/);
    expect(checkWhy(undefined)).toBeUndefined();
    expect(checkWhy(" shorter answers ")).toBe("shorter answers");
    expect(() => checkWhy("two\nlines")).toThrow(/one line/);
  });

  it("keeps the hash of the built-in text it was made from, as the Studio makes it", () => {
    // sha256("abc"), as Python's hashlib gives it
    expect(promptHash("abc")).toBe("ba7816bf8f01cfea");
    expect(checkBase("ba7816bf8f01cfea")).toBe("ba7816bf8f01cfea");
    expect(() => checkBase("nope")).toThrow(/16 hex digits/);
  });

  it("names the Studio's jobs, and the live one is a setting", async () => {
    expect(isSlot("job:story")).toBe(true);
    expect(isSlot("job:voice")).toBe(false);
    expect(liveKey("job:story")).toBe("prompt.live.job:story");
    expect(liveOf({}, "job:story")).toBeUndefined();
    expect(liveOf({ "prompt.live.job:story": { value: "3", by: "operator", updated: "2026-12-16T12:00:00.000Z" } }, "job:story")).toEqual({ version: 3, by: "operator", since: "2026-12-16T12:00:00.000Z" });
    const store = await openStore({});
    const v = await store.addPromptVersion({ slot: "job:story", text: "Ballads.", baseHash: promptHash("built"), by: "operator" }, "2026-12-16T12:00:00.000Z");
    expect(await liveText(store, "job:story")).toBeUndefined();
    await store.setSetting(liveKey("job:story"), String(v.version), "operator", "2026-12-16T12:01:00.000Z");
    expect(await liveText(store, "job:story")).toEqual({ version: 1, text: "Ballads." });
    // a pointer to a version that is not there reads as the built-in one
    await store.setSetting(liveKey("job:story"), "9", "operator", "2026-12-16T12:02:00.000Z");
    expect(await liveText(store, "job:story")).toBeUndefined();
    await store.close();
  });
});
