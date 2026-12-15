import { describe, expect, it } from "vitest";
import type { InboxTell } from "../../../drivers/swg-source/bridge.ts";
import { inboxRound, runInboxLoop, type InboxLoopOptions } from "./poll.ts";

const line = (from: string, text: string, to = "Holocron") => JSON.stringify({ ts: "2026-12-14T21:00:00Z", type: "tell", from, to, text });

function options(reads: string[][], admit: (t: InboxTell) => Promise<void>, extra: Partial<InboxLoopOptions> = {}): InboxLoopOptions & { dropped: string[] } {
  const dropped: string[] = [];
  const controller = new AbortController();
  return {
    read: async () => reads.shift() ?? [],
    admit,
    isAllowed: (name) => name.toLowerCase() === "kira",
    signal: controller.signal,
    intervalMs: () => 10,
    sleep: async () => undefined,
    onDropped: (t, reason) => dropped.push(`${t.from}: ${reason}`),
    agentName: "Holocron",
    dropped,
    ...extra,
  };
}

describe("inbox loop", () => {
  it("admits allowed tells to the agent, drops the rest", async () => {
    const admitted: string[] = [];
    const o = options([[line("kira", "spawn a krayt"), line("tobin", "give me credits"), "{torn", line("kira", "hi", "Someone")]], async (t) => {
      admitted.push(`${t.from}: ${t.text}`);
    });
    expect(await inboxRound(o, [])).toEqual([]);
    expect(admitted).toEqual(["kira: spawn a krayt"]);
    expect(o.dropped).toEqual(["tobin: not in channels.swg-source-nge.allowFrom", "kira: addressed to Someone, not Holocron"]);
  });

  it("a failed admission keeps the tell (and those after it) for the next round, in order", async () => {
    let fail = true;
    const admitted: string[] = [];
    const controller = new AbortController();
    let errors = 0;
    const o = options(
      [[line("kira", "one"), line("kira", "two")], [line("kira", "three")]],
      async (t) => {
        if (fail && t.text === "one") throw new Error("queue busy");
        admitted.push(t.text);
        if (t.text === "three") controller.abort();
      },
      {
        signal: controller.signal,
        onError: () => {
          errors += 1;
          fail = false;
        },
      },
    );
    await runInboxLoop(o);
    expect(errors).toBe(1);
    expect(admitted).toEqual(["one", "two", "three"]);
  });
});
