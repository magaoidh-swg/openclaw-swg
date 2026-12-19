// What of the game's events wakes an agent (wake.ts): the rules the channel plugin held, now the service's.
import { describe, expect, it } from "vitest";
import { parseEventLine, type AgentEvent } from "./bridge.ts";
import { MOMENTS_MAX, wakesOf, type WakeLookups } from "./wake.ts";

const line = (o: Record<string, unknown>) => parseEventLine(JSON.stringify({ ts: "2026-12-16T12:00:00Z", ...o })) as AgentEvent;
const nothing: WakeLookups = { chronicle: async () => undefined, prop: async () => undefined, question: async () => undefined, turn: async () => undefined };

describe("what wakes an agent", () => {
  it("a scene of a story the server runs wakes it only for a spoken line, and one turn holds six moments at most", async () => {
    const fight = ["attacked", "half", "low", "defeated"].map((kind) => line({ type: "scene", scene: "st-ambush", actor: "9001", kind, who: "kira" }));
    expect(await wakesOf(fight, nothing)).toEqual([]);
    const said = await wakesOf([...fight, line({ type: "scene", scene: "st-ambush", actor: "9001", kind: "heard", who: "kira", text: "Stop!" })], nothing);
    expect(said.map((w) => [w.kind, w.mode, w.player, w.about])).toEqual([["scene", "gamemaster", "kira", "scene st-ambush"]]);
    const many = Array.from({ length: MOMENTS_MAX + 3 }, (_, i) => line({ type: "scene", scene: "sc-1", actor: "9001", kind: "heard", who: "kira", text: `line ${i}` }));
    const [w] = await wakesOf(many, nothing);
    expect(w?.text).toContain("line 5");
    expect(w?.text).not.toContain("line 6");
    expect(w?.text).toContain("and 3 more (scene_events)");
  });

  it("a quest, a find and an answer wake only when they are this server's, and a story without its id wakes nobody", async () => {
    const events = [
      line({ type: "chronicle", player: "kira", oid: "700", kind: "complete" }),
      line({ type: "prop", kind: "found", oid: "801", player: "kira" }),
      line({ type: "answer", id: "qa-1", player: "kira", answer: "yes" }),
      line({ type: "answer", id: "qs-1", player: "kira", answer: "yes" }),
      line({ type: "story", kind: "returned", player: "kira", title: "no id" }),
    ];
    expect(await wakesOf(events, nothing)).toEqual([]);
    const ours: WakeLookups = {
      chronicle: async () => ({ title: "What Pell Owes", story: "the-well-0000" }),
      prop: async () => ({ name: "a letter" }),
      question: async () => ({ turn: 4, purpose: "agent" }),
      turn: async () => ({ name: "Keeper", mode: "gamemaster", player: "kira", lane: "keeper:kira", quiet: true, asked: false }),
    };
    const woken = await wakesOf(events, ours);
    // a story's own choice (qs-) is the server's, not an agent's
    expect(woken.map((x) => [x.kind, x.source])).toEqual([
      ["quest", "quest:700:complete"],
      ["quest", "prop:801:found"],
      ["answer", "answer:qa-1"],
    ]);
    expect(woken[2]?.of).toEqual({ name: "Keeper", mode: "gamemaster", player: "kira", lane: "keeper:kira", quiet: true, asked: false });
  });

  it("a returning player's story id is 3 to 60 characters, and a longer one wakes nobody (#533)", async () => {
    const id = "a".repeat(60);
    const woken = await wakesOf([line({ type: "story", kind: "returned", player: "kira", story: id, title: "A long id" })], nothing);
    expect(woken.map((w) => w.about)).toEqual([`story ${id}`]);
    expect(await wakesOf([line({ type: "story", kind: "returned", player: "kira", story: "ab", title: "short" })], nothing)).toEqual([]);
    expect(await wakesOf([line({ type: "story", kind: "returned", player: "kira", story: "a".repeat(61), title: "too long" })], nothing)).toEqual([]);
  });
});
