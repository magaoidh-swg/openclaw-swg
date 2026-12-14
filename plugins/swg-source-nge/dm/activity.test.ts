import { describe, expect, it } from "vitest";
import { lastTellSent, noteTellSent, startWorkingNotices } from "./activity.ts";

/** A hand-driven clock and timer queue, so the tests never wait. */
function fakeTime(startAt = 1_000_000) {
  let now = startAt;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (h: unknown) => {
      timers.delete(h as number);
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

function notices(name: string, t: ReturnType<typeof fakeTime>, sent: string[], extra: Partial<Parameters<typeof startWorkingNotices>[0]> = {}) {
  return startWorkingNotices({
    name,
    ackAfterMs: 6_000,
    ackText: "On it",
    stillWorkingMs: 45_000,
    stillWorkingText: "Still working",
    send: async (text) => {
      sent.push(text);
      noteTellSent(name, t.now());
    },
    now: t.now,
    setTimer: t.setTimer,
    clearTimer: t.clearTimer,
    ...extra,
  });
}

describe("working notices", () => {
  it("acks a slow request once, then says it is still working", () => {
    const t = fakeTime();
    const sent: string[] = [];
    const stop = notices("kira", t, sent);
    t.advance(5_999);
    expect(sent).toEqual([]);
    t.advance(1);
    expect(sent).toEqual(["On it"]);
    t.advance(45_000);
    expect(sent).toEqual(["On it", "Still working"]);
    stop();
    t.advance(200_000);
    expect(sent).toHaveLength(2);
  });

  it("says nothing when the reply comes first", () => {
    const t = fakeTime();
    const sent: string[] = [];
    const stop = notices("tobin", t, sent);
    t.advance(3_000);
    stop();
    t.advance(100_000);
    expect(sent).toEqual([]);
  });

  it("skips the ack when the agent already sent its own progress tell", () => {
    const t = fakeTime(2_000_000);
    const sent: string[] = [];
    const stop = notices("vex", t, sent);
    t.advance(2_000);
    noteTellSent("Vex", t.now()); // the agent's nge_tell, any case
    t.advance(10_000);
    expect(sent).toEqual([]);
    // its progress tell (at 2 s) keeps "still working" quiet until 45 s of silence; the check
    // after the ack runs at 6 + 45 = 51 s, when 49 s have passed
    t.advance(30_000); // 42 s
    expect(sent).toEqual([]);
    t.advance(10_000); // 52 s
    expect(sent).toEqual(["Still working"]);
    stop();
  });

  it("caps the still-working lines and honours 0 = off", () => {
    const t = fakeTime(3_000_000);
    const sent: string[] = [];
    const stop = notices("rook", t, sent, { maxStillWorking: 2 });
    t.advance(600_000);
    expect(sent).toEqual(["On it", "Still working", "Still working"]);
    stop();

    const t2 = fakeTime(4_000_000);
    const sent2: string[] = [];
    const stop2 = notices("wren", t2, sent2, { ackAfterMs: 0, stillWorkingMs: 0 });
    t2.advance(600_000);
    expect(sent2).toEqual([]);
    stop2();
  });

  it("records tells case-insensitively", () => {
    noteTellSent("Quill", 42);
    expect(lastTellSent("quill")).toBe(42);
    expect(lastTellSent("nobody-here")).toBe(0);
  });
});
