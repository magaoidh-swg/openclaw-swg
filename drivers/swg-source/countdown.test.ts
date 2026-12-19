import { describe, expect, it } from "vitest";
import { closeSentence, readClose, readTimer, timerSentence } from "./countdown.ts";

// Every answer of docs/design/gm-bridge-protocol.md, "The countdown bar" (#396), and what is not one of them.
describe("what the game answers narrate how=timer", () => {
  it("reads a bar shown, with or without one closed or gone before it", () => {
    expect(readTimer(true, "timer shown page=412 seconds=900 left=900")).toEqual({ kind: "shown", page: "412", seconds: 900, left: 900 });
    expect(readTimer(true, "timer shown page=413 seconds=900 left=600 (closed page=412)")).toEqual({ kind: "shown", page: "413", seconds: 900, left: 600, replaced: { page: "412", how: "closed" } });
    expect(readTimer(true, "timer shown page=414 seconds=60 left=1 (gone page=413)")).toEqual({ kind: "shown", page: "414", seconds: 60, left: 1, replaced: { page: "413", how: "gone" } });
  });

  it("reads each failure, and the game's own refusals", () => {
    expect(readTimer(false, "the bar could not be opened")).toEqual({ kind: "not_opened" });
    expect(readTimer(false, "the bar could not be opened (closed page=7)")).toEqual({ kind: "not_opened", replaced: { page: "7", how: "closed" } });
    expect(readTimer(false, "the open bar (page=7) could not be closed; no new bar")).toEqual({ kind: "stuck", page: "7" });
    for (const text of ["text: 1 to 200 characters for timer", "seconds: 1 to 3600 (the bar's whole time)", "elapsed: 0 to seconds - 1 (the time already gone)", "how: message, box, comm, mail or timer"]) {
      expect(readTimer(false, text)).toEqual({ kind: "refused", text });
    }
  });

  it("does not guess at an answer it does not know", () => {
    expect(readTimer(true, "done")).toEqual({ kind: "unknown", text: "done" });
    expect(readTimer(true, "timer shown page=412 seconds=900")).toEqual({ kind: "unknown", text: "timer shown page=412 seconds=900" });
    // a failure worded as a success is not one
    expect(readTimer(false, "timer shown page=412 seconds=900 left=900")).toEqual({ kind: "unknown", text: "timer shown page=412 seconds=900 left=900" });
    expect(timerSentence(readTimer(true, "done"), "kira")).toBe("the game answered in words this server does not know, so nothing is said of the bar: done");
  });

  it("tells the agent what the player sees and what to do next", () => {
    expect(timerSentence(readTimer(true, "timer shown page=413 seconds=900 left=600 (closed page=412)"), "kira")).toBe(
      "the bar is up for kira: page 413, 900 s in all, 600 s left. The game closes it at zero; close it sooner with narrate how=timer_close page=413. It is not shown again after a logout: show it again at their next login with elapsed. The bar that was open (page 412) was closed first: a player has one bar.",
    );
    expect(timerSentence(readTimer(false, "the open bar (page=7) could not be closed; no new bar"), "kira")).toMatch(/^NO new bar/);
  });
});

describe("what the game answers timer_close", () => {
  it("reads closed, gone and nothing open as done", () => {
    expect(readClose(true, "closed page=412")).toEqual({ kind: "closed", page: "412" });
    expect(readClose(true, "gone page=412")).toEqual({ kind: "gone", page: "412" });
    expect(readClose(true, "no bar open")).toEqual({ kind: "none" });
  });

  it("reads each failure", () => {
    expect(readClose(false, "page 412 is not the open bar (page=413); left open")).toEqual({ kind: "other_open", page: "412", open: "413" });
    expect(readClose(false, "page 413 could not be closed (the player's client is not connected); still the open bar")).toEqual({ kind: "no_client", page: "413" });
    expect(readClose(false, "page: the page id narrate how=timer answered, or leave it out")).toEqual({ kind: "refused", text: "page: the page id narrate how=timer answered, or leave it out" });
  });

  it("does not guess at an answer it does not know", () => {
    expect(readClose(true, "closed")).toEqual({ kind: "unknown", text: "closed" });
    expect(readClose(false, "no bar open")).toEqual({ kind: "unknown", text: "no bar open" });
    expect(closeSentence(readClose(true, "closed page=412"), "kira")).toBe("the bar (page 412) is closed for kira");
    expect(closeSentence(readClose(true, "no bar open"), "kira")).toBe("kira has no bar open: nothing was closed");
  });
});
