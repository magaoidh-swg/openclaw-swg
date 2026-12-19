// A reward with a choice (#402): the table of its states, and the moves that overlap, on each store.
import { describe, expect, it } from "vitest";
import { openStore, type Store } from "../../packages/core/store.ts";
import { CHOICE_MOVES, isPending, isSettled, nextState, type ChoiceMove, type ChoiceState } from "./reward-choice-state.ts";
import { createRewardChoices } from "./reward-choice.ts";

describe("the states of a reward with a choice", () => {
  const states: Array<ChoiceState | undefined> = [undefined, "waiting", "open", "closed", "paying", "answered", "lapsed"];
  const moves = Object.keys(CHOICE_MOVES) as ChoiceMove[];

  it("moves only as the table says", () => {
    const table = Object.fromEntries(states.map((s) => [s ?? "none", Object.fromEntries(moves.map((m) => [m, nextState(s, m) ?? "-"]))]));
    expect(table).toEqual({
      none: { due: "waiting", offer: "-", unoffer: "-", close: "-", claim: "-", release: "-", pay: "-", lapse: "-" },
      waiting: { due: "-", offer: "open", unoffer: "-", close: "closed", claim: "paying", release: "-", pay: "-", lapse: "lapsed" },
      open: { due: "-", offer: "open", unoffer: "waiting", close: "closed", claim: "paying", release: "-", pay: "-", lapse: "lapsed" },
      closed: { due: "-", offer: "open", unoffer: "-", close: "closed", claim: "paying", release: "-", pay: "-", lapse: "lapsed" },
      paying: { due: "-", offer: "-", unoffer: "-", close: "-", claim: "-", release: "waiting", pay: "answered", lapse: "-" },
      answered: { due: "-", offer: "-", unoffer: "-", close: "-", claim: "-", release: "-", pay: "-", lapse: "-" },
      lapsed: { due: "-", offer: "-", unoffer: "-", close: "-", claim: "-", release: "-", pay: "-", lapse: "-" },
    });
  });

  it("nothing leaves answered or lapsed, and a pick is claimed once", () => {
    for (const s of ["answered", "lapsed"] as const) for (const m of moves) expect(nextState(s, m)).toBeUndefined();
    expect(nextState(nextState("open", "claim"), "claim")).toBeUndefined();
    expect(states.filter(isSettled)).toEqual(["answered", "lapsed"]);
    expect(states.filter(isPending)).toEqual(["waiting", "open", "closed", "paying"]);
  });
});

const url = process.env.TEST_DATABASE_URL;
const backends: Array<[string, () => Promise<Store>]> = [["memory", () => openStore({})]];
if (url) backends.push(["PostgreSQL", () => openStore({ databaseUrl: url })]);

describe.each(backends)("overlapping moves of a reward with a choice (%s)", (_name, open) => {
  const choose = [
    { label: "A medical stimpack", kind: "static_item", name: "item_stimpack_a_02_01" },
    { label: "Three hundred credits", kind: "credits", count: 300 },
  ];
  const run = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const answer = (oid: string, index: number) => {
    const raw = { ts: "2026-12-16T12:20:00Z", type: "answer", id: `rc-${oid}`, player: "Kira", answer: "choice", index };
    return { ...raw, raw: JSON.stringify(raw) };
  };

  /** The store, with a gate: a write that would mark the choice open waits until the gate is let go. */
  async function gated() {
    const store = await open();
    let release: () => void = () => undefined;
    let shut = false;
    const gate = () => (shut ? new Promise<void>((r) => (release = r)) : Promise.resolve());
    const opens = (v: string) => v.includes('"state":"open"');
    const wrapped = new Proxy(store, {
      get(target, prop, receiver) {
        if (prop === "kvSet") return async (k: string, v: string) => (opens(v) && (await gate()), target.kvSet(k, v));
        if (prop === "kvSwap") return async (k: string, from: string, to: string) => (opens(to) && (await gate()), target.kvSwap(k, from, to));
        return Reflect.get(target, prop, receiver);
      },
    });
    const paid: string[] = [];
    const rc = createRewardChoices({
      store: async () => wrapped,
      iso: () => "2026-12-16T12:00:00.000Z",
      ask: async () => undefined,
      pay: async (_p, r) => (paid.push(`${r.kind} ${r.name ?? r.count}`), "result: 1 grant kira ok done"),
      log: async () => undefined,
      journal: () => undefined,
    });
    return { store, rc, paid, shut: () => (shut = true), open: () => ((shut = false), release()) };
  }

  it("a window opened again while the pick is paid cannot put the choice back to open: a second pick pays nothing", async () => {
    const { store, rc, paid, shut, open: letGo } = await gated();
    const oid = `9${run}`;
    await store.kvSet(`chronicle:${oid}`, JSON.stringify({ player: "kira", spec: { title: "The Crate", rewards: [], choose } }));
    await rc.due(oid);
    // the login's reopen read the choice open and is about to write it open again; the pick lands before that write
    shut();
    const reopening = rc.reopen("kira", "login");
    await new Promise((r) => setTimeout(r, 50));
    await rc.answered(answer(oid, 1) as never);
    letGo();
    await reopening;
    await rc.answered(answer(oid, 0) as never);
    expect(paid).toEqual(["credits 300"]);
    expect(JSON.parse((await store.kvGet(`chronicle:${oid}`)) ?? "{}").choice).toMatchObject({ state: "answered", picked: 1 });
  });

  it("answers that arrive together claim the pick once", async () => {
    const { store, rc, paid } = await gated();
    const oid = `8${run}`;
    await store.kvSet(`chronicle:${oid}`, JSON.stringify({ player: "kira", spec: { title: "The Crate", rewards: [], choose } }));
    await rc.due(oid);
    await Promise.all([0, 1, 0, 1, 1].map((i) => rc.answered(answer(oid, i) as never)));
    expect(paid).toHaveLength(1);
  });
});
