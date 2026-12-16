import { describe, expect, it } from "vitest";
import { parseInboxLine } from "../../../drivers/swg-source/bridge.ts";
import { isSceneMessage, sceneMessages } from "./scene.ts";

const scene = (kind: string, who: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ ts: "2026-12-16T06:16:55Z", type: "scene", scene: "dunes", actor: "501", kind, who, ...extra });

describe("scene messages", () => {
  it("turns what a player caused into one message from that player, as a tell line", () => {
    const lines = [
      scene("near", "Aibrolk"),
      scene("heard", "Aibrolk", { text: "I never touched\nthat crate." }),
      scene("attacked", "Aibrolk"),
      scene("left", "Aibrolk"),
      JSON.stringify({ ts: "2026-12-16T06:17:00Z", type: "login", player: "kira" }),
      "{torn",
    ];
    const out = sceneMessages(lines, "Holocron", () => false);
    expect(out).toHaveLength(1);
    const tell = parseInboxLine(out[0] ?? "");
    expect(tell).toMatchObject({ from: "aibrolk", to: "Holocron", ts: "2026-12-16T06:16:55Z" });
    expect(isSceneMessage(tell?.text ?? "")).toBe(true);
    expect(tell?.text).toContain('(scene dunes) This is not a tell.');
    expect(tell?.text).toContain('actor 501 heard aibrolk say: "I never touched that crate."; aibrolk attacked actor 501');
    expect(tell?.text).not.toContain("near");
  });

  it("keeps players and scenes apart, and caps a busy fight", () => {
    const fight = Array.from({ length: 9 }, () => scene("attacked", "kira"));
    const out = sceneMessages([...fight, scene("heard", "tobin", { text: "hello" }), JSON.stringify({ ts: "t", type: "scene", scene: "gate", actor: "9", kind: "defeated", who: "kira" })], "Holocron", () => false).map((l) => parseInboxLine(l));
    expect(out.map((t) => t?.from)).toEqual(["kira", "tobin", "kira"]);
    expect(out[0]?.text).toContain("and 3 more (scene_events)");
    expect(out[2]?.text).toContain("(scene gate)");
    expect(out[2]?.text).toContain("actor 9 was defeated by kira");
  });

  it("sends nothing for a player whose turn is running, and nothing when nothing woke", () => {
    expect(sceneMessages([scene("heard", "Kira", { text: "hi" })], "Holocron", (p) => p === "kira")).toEqual([]);
    expect(sceneMessages([scene("near", "kira"), scene("expired", "kira"), scene("reacted", "kira")], "Holocron", () => false)).toEqual([]);
  });

  it("tells the agent once when a quest of its own is completed or abandoned", () => {
    const quest = (kind: string) => JSON.stringify({ ts: "2026-12-16T06:44:41Z", type: "chronicle", player: "Aibrolk", oid: "700", kind, title: "The Owed Crate", tasks: 3 });
    const out = sceneMessages([quest("activated"), quest("task"), quest("complete")], "Holocron", () => true).map((l) => parseInboxLine(l));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ from: "aibrolk", to: "Holocron" });
    expect(out[0]?.text).toContain("(quest The Owed Crate) This is not a tell. The game reports that Aibrolk completed this quest of yours.");
    expect(isSceneMessage(out[0]?.text ?? "")).toBe(true);
    expect(parseInboxLine(sceneMessages([quest("abandoned")], "Holocron", () => false)[0] ?? "")?.text).toContain("abandoned this quest");
  });

  it("tells the agent when something it placed was found, and not when it expired", () => {
    const prop = (kind: string) => JSON.stringify({ ts: "2026-12-16T07:17:56Z", type: "prop", player: "aibrolk", oid: "117672586", kind, name: "A dusty crate", who: "aibrolk" });
    const out = sceneMessages([prop("found"), prop("expired")], "Holocron", () => true).map((l) => parseInboxLine(l));
    expect(out).toHaveLength(1);
    expect(out[0]?.text).toContain("(quest found: A dusty crate) This is not a tell. The game reports that aibrolk found what you placed for them");
  });

  it("wakes the agent when a player with an open story is back", () => {
    const back = JSON.stringify({ ts: "2026-12-16T08:44:52Z", type: "story", kind: "returned", player: "aibrolk", story: "the-well-at-dusk-k3f9", title: "The Well at Dusk" });
    const out = sceneMessages([back], "Holocron", () => true).map((l) => parseInboxLine(l));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ from: "aibrolk", to: "Holocron" });
    expect(out[0]?.text).toContain("(story The Well at Dusk) This is not a tell. aibrolk is back in the game and has an open story of yours: the-well-at-dusk-k3f9.");
    expect(isSceneMessage(out[0]?.text ?? "")).toBe(true);
    // without a story id there is nothing to read
    expect(sceneMessages([JSON.stringify({ ts: "t", type: "story", kind: "returned", player: "aibrolk", story: "NOT AN ID" })], "Holocron", () => false)).toEqual([]);
  });

  it("lets a scene the server runs play: only what the player says reaches the agent", () => {
    const ev = (kind: string, text?: string) => JSON.stringify({ ts: "2026-12-16T10:24:17Z", type: "scene", scene: "st-7n6c-1-3", actor: "130555253", kind, who: "aibrolk", text });
    expect(sceneMessages([ev("attacked"), ev("half"), ev("low"), ev("defeated")], "Holocron", () => false)).toEqual([]);
    const out = sceneMessages([ev("defeated"), ev("heard", "Where is Dravis?")], "Holocron", () => false).map((l) => parseInboxLine(l));
    expect(out).toHaveLength(1);
    expect(out[0]?.text).toContain('actor 130555253 heard aibrolk say: "Where is Dravis?"');
    expect(out[0]?.text).not.toContain("defeated");
  });

  it("leaves a character that answers by itself alone", () => {
    const ev = (scene: string) => JSON.stringify({ ts: "2026-12-16T10:24:17Z", type: "scene", scene, actor: "130555253", kind: "heard", who: "aibrolk", text: "Hello there." });
    expect(sceneMessages([ev("wv-abcd1234")], "Holocron", () => false)).toEqual([]);
    // and a story's scene whose characters answer for themselves
    expect(sceneMessages([ev("sv-7n6c-1-3")], "Holocron", () => false)).toEqual([]);
    // one that only listens still wakes the agent, who answers through it
    expect(sceneMessages([ev("w-abcd1234")], "Holocron", () => false)).toHaveLength(1);
  });

  it("knows its own messages from a player's tell", () => {
    expect(isSceneMessage("(scene dunes) This is not a tell.")).toBe(true);
    expect(isSceneMessage("a bounty hunter is after me")).toBe(false);
  });
});

describe("an answer to a question in a window", () => {
  const answer = (id: string, value: string) => JSON.stringify({ ts: "2026-12-16T06:20:00Z", type: "answer", id, player: "Kira", oid: "2", kind: "yesno", answer: value });
  it("wakes the agent for its own question and for a ticket's, and never for a story's choice", () => {
    const out = sceneMessages([answer("qa-ak3f9a2bc1", "yes"), answer("qt-ak3f9a2bc2", "closed"), answer("qs-the-offer-ab12-1-2", "choice")], "Holocron", () => false);
    expect(out).toHaveLength(2);
    const [own, ticket] = out.map((line) => parseInboxLine(line));
    expect(own).toMatchObject({ from: "kira", to: "Holocron" });
    expect(own?.text).toBe("(answer qa-ak3f9a2bc1) This is not a tell. Kira answered your question (ask action=answer id=qa-ak3f9a2bc1). Read it and go on from there. What you write as your answer is not shown to the player.");
    expect(ticket?.text).toContain("Kira closed the window of a support ticket's question (ticket action=list shows which");
    expect(isSceneMessage(own?.text ?? "")).toBe(true);
    // an id that is not one of the service's is nobody's
    expect(sceneMessages([answer("x; rm -rf", "yes")], "Holocron", () => false)).toEqual([]);
  });
});
