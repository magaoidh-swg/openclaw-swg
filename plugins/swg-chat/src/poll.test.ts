import { describe, expect, it } from "vitest";
import type { SwgInbox, SwgInboxMessage } from "./client.ts";
import { isCharacterAllowed } from "./config.ts";
import { backoffDelay, runPollLoop, type PollStatus } from "./poll.ts";

const msg = (id: number, from = "Dele", text = `tell ${id}`): SwgInboxMessage => ({ id, from, text, time: 1765540000 + id });

/**
 * A fake Core3 inbox with the contract's semantics: a poll drops every message
 * up to `after`, then returns the ones above it.
 */
function fakeInbox(initial: SwgInboxMessage[] = []) {
  let queue = [...initial];
  const afters: number[] = [];
  return {
    afters,
    push: (...m: SwgInboxMessage[]) => queue.push(...m),
    pending: () => queue.map((m) => m.id),
    async fetch(after: number): Promise<SwgInbox> {
      afters.push(after);
      queue = queue.filter((m) => m.id > after);
      return { agent: "Holocron", lastId: queue.at(-1)?.id ?? after, messages: [...queue] };
    },
  };
}

/** Sleep that records delays and never waits, so tests stay fast. */
function recordingSleep() {
  const delays: number[] = [];
  return { delays, sleep: async (ms: number) => void delays.push(ms) };
}

describe("runPollLoop", () => {
  it("admits messages in order and acknowledges them on the next poll", async () => {
    const inbox = fakeInbox([msg(1), msg(2, "Karrde")]);
    const controller = new AbortController();
    const admitted: number[] = [];
    const { sleep } = recordingSleep();
    const result = await runPollLoop({
      signal: controller.signal,
      sleep,
      fetchInbox: async (after) => {
        const res = await inbox.fetch(after);
        if (inbox.afters.length === 2) controller.abort();
        return res;
      },
      admit: async (m) => void admitted.push(m.id),
      isAllowed: () => true,
    });
    expect(admitted).toEqual([1, 2]);
    expect(inbox.afters).toEqual([0, 2]);
    expect(inbox.pending()).toEqual([]);
    expect(result.after).toBe(2);
  });

  it("does not acknowledge a message whose admission failed, and redelivers it", async () => {
    const inbox = fakeInbox([msg(1), msg(2), msg(3)]);
    const controller = new AbortController();
    const attempts: number[] = [];
    let failOnce = true;
    const statuses: PollStatus[] = [];
    const { sleep, delays } = recordingSleep();
    await runPollLoop({
      signal: controller.signal,
      sleep,
      backoff: { initialMs: 100, maxMs: 1000 },
      onStatus: (s) => statuses.push(s),
      fetchInbox: async (after) => {
        const res = await inbox.fetch(after);
        if (inbox.afters.length === 3) controller.abort();
        return res;
      },
      admit: async (m) => {
        attempts.push(m.id);
        if (m.id === 2 && failOnce) {
          failOnce = false;
          throw new Error("queue unavailable");
        }
      },
      isAllowed: () => true,
    });
    // 1 ok, 2 fails -> cursor stays at 1; next poll (after=1) redelivers 2 and 3.
    expect(attempts).toEqual([1, 2, 2, 3]);
    expect(inbox.afters).toEqual([0, 1, 3]);
    expect(delays).toContain(100);
    expect(statuses.some((s) => s.kind === "error")).toBe(true);
  });

  it("backs off exponentially on poll errors, capped, and resets after success", async () => {
    const controller = new AbortController();
    const { sleep, delays } = recordingSleep();
    const statuses: PollStatus[] = [];
    let calls = 0;
    await runPollLoop({
      signal: controller.signal,
      sleep,
      minEmptyPollMs: 0,
      backoff: { initialMs: 100, maxMs: 500 },
      onStatus: (s) => statuses.push(s),
      fetchInbox: async () => {
        calls += 1;
        if (calls <= 5) throw new Error("ECONNREFUSED");
        if (calls === 6) return { messages: [] };
        if (calls === 7) throw new Error("ECONNRESET");
        controller.abort();
        return { messages: [] };
      },
      admit: async () => {},
      isAllowed: () => true,
    });
    expect(delays).toEqual([100, 200, 400, 500, 500, 100]);
    expect(statuses.map((s) => s.kind)).toEqual(["error", "error", "error", "error", "error", "connected", "error"]);
  });

  it("drops and acknowledges tells from characters not in allowFrom", async () => {
    const inbox = fakeInbox([msg(1, "Stranger"), msg(2, "dele"), msg(3, "Other")]);
    const controller = new AbortController();
    const admitted: string[] = [];
    const dropped: string[] = [];
    const { sleep } = recordingSleep();
    await runPollLoop({
      signal: controller.signal,
      sleep,
      fetchInbox: async (after) => {
        const res = await inbox.fetch(after);
        if (inbox.afters.length === 2) controller.abort();
        return res;
      },
      admit: async (m) => void admitted.push(m.from),
      isAllowed: (name) => isCharacterAllowed(["dele"], name),
      onDropped: (m) => dropped.push(m.from),
    });
    expect(admitted).toEqual(["dele"]);
    expect(dropped).toEqual(["Stranger", "Other"]);
    expect(inbox.afters).toEqual([0, 3]);
  });

  it("skips messages at or below the cursor and follows a server id reset", async () => {
    const controller = new AbortController();
    const admitted: number[] = [];
    const afters: number[] = [];
    const responses: SwgInbox[] = [
      { lastId: 5, messages: [msg(4), msg(5)] },
      // Server restarted: ids start again from 1, and it returns what it holds.
      { lastId: 1, messages: [msg(1)] },
      { lastId: 2, messages: [msg(2)] },
    ];
    const { sleep } = recordingSleep();
    await runPollLoop({
      signal: controller.signal,
      sleep,
      initialAfter: 4,
      fetchInbox: async (after) => {
        afters.push(after);
        const res = responses.shift()!;
        if (responses.length === 0) controller.abort();
        return res;
      },
      admit: async (m) => void admitted.push(m.id),
      isAllowed: () => true,
    });
    expect(afters).toEqual([4, 5, 1]);
    expect(admitted).toEqual([5, 1]);
  });

  it("pads fast empty polls so a server ignoring wait cannot spin the loop", async () => {
    const controller = new AbortController();
    const { sleep, delays } = recordingSleep();
    let t = 0;
    let calls = 0;
    await runPollLoop({
      signal: controller.signal,
      sleep,
      now: () => t,
      minEmptyPollMs: 1000,
      fetchInbox: async () => {
        t += 200;
        if (++calls === 2) controller.abort();
        return { messages: [] };
      },
      admit: async () => {},
      isAllowed: () => true,
    });
    expect(delays).toEqual([800]);
  });

  it("stops when the signal aborts mid-poll without reporting an error", async () => {
    const controller = new AbortController();
    const statuses: PollStatus[] = [];
    const done = runPollLoop({
      signal: controller.signal,
      onStatus: (s) => statuses.push(s),
      fetchInbox: (_after, signal) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))),
      admit: async () => {},
      isAllowed: () => true,
    });
    controller.abort();
    await expect(done).resolves.toEqual({ after: 0 });
    expect(statuses).toEqual([]);
  });
});

describe("backoffDelay", () => {
  it("doubles from the initial delay up to the cap", () => {
    expect([0, 1, 2, 3, 10].map((n) => backoffDelay(n, 1000, 60000))).toEqual([0, 1000, 2000, 4000, 60000]);
  });
});
