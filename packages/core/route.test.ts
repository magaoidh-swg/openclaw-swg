// Where a tell goes (route.ts), and how its line is read (tells.ts). Pure rules, no game.
import { describe, expect, it } from "vitest";
import { checkName, NameProblem, needsSender, refusalAnswer, routeTell, type TellName } from "./route.ts";
import { parseInboxLine, parseStaffFlags, tellKey } from "./tells.ts";

const name = (over: Partial<TellName> & { name: string }): TellName => ({ mode: "support", access: "everyone", characters: [], on: true, greeting: "", ...over });
const NAMES = [name({ name: "Support" }), name({ name: "Writer", mode: "author", access: "staff" }), name({ name: "Testers", mode: "qa", access: "list", characters: ["kira"] }), name({ name: "Closed", on: false })];
const RULES = { modes: ["developer", "qa", "support", "author"], ownerOnly: ["developer"] };

describe("routing a tell", () => {
  it("routes a tell to a name everyone may use, whatever case the name was typed in", () => {
    expect(routeTell({ from: "Kira", to: "support", text: "my quest item is gone" }, NAMES)).toEqual({ decision: "routed", reason: "", name: "Support", mode: "support", note: "would go to Support (support)" });
  });

  it("refuses with one reason each: no such name, switched off, not allowed, the name itself, no text", () => {
    const why = (from: string, to: string, text = "hi", admin?: boolean) => routeTell({ from, to, text }, NAMES, { admin }).reason;
    expect(why("kira", "Nobody")).toBe("no_name");
    expect(why("kira", "")).toBe("no_name");
    expect(why("kira", "Closed")).toBe("off");
    expect(why("tobin", "Testers")).toBe("not_allowed");
    expect(why("Support", "Support")).toBe("self");
    // one name writing to another is not a player either
    expect(why("writer", "Support")).toBe("self");
    expect(why("kira", "Support", "   ")).toBe("empty");
    // a refusal for a name that exists says which name and mode it was
    expect(routeTell({ from: "kira", to: "closed", text: "hi" }, NAMES)).toMatchObject({ decision: "refused", name: "Closed", mode: "support" });
    expect(routeTell({ from: "kira", to: "Nobody", text: "hi" }, NAMES).name).toBeUndefined();
  });

  it("a staff name refuses a player, refuses what the game could not confirm, and accepts an admin", () => {
    const tell = { from: "tobin", to: "Writer", text: "draft a quest" };
    expect(routeTell(tell, NAMES, { admin: false })).toMatchObject({ decision: "refused", reason: "not_allowed" });
    expect(routeTell(tell, NAMES, {})).toMatchObject({ decision: "refused", reason: "not_allowed" });
    expect(routeTell(tell, NAMES, {}).note).toContain("could not confirm");
    expect(routeTell(tell, NAMES, { admin: true })).toMatchObject({ decision: "routed", name: "Writer", mode: "author" });
  });

  it("a name with a list accepts the characters on it and nobody else, admin or not", () => {
    expect(routeTell({ from: "Kira", to: "Testers", text: "go" }, NAMES).decision).toBe("routed");
    expect(routeTell({ from: "tobin", to: "Testers", text: "go" }, NAMES, { admin: true }).reason).toBe("not_allowed");
  });

  it("asks the game about the sender only when the answer decides something", () => {
    expect(needsSender({ from: "tobin", to: "Writer", text: "hi" }, NAMES)).toBe(true);
    expect(needsSender({ from: "tobin", to: "Support", text: "hi" }, NAMES)).toBe(false);
    expect(needsSender({ from: "tobin", to: "Nobody", text: "hi" }, NAMES)).toBe(false);
    expect(needsSender({ from: "tobin", to: "Writer", text: " " }, NAMES)).toBe(false);
    expect(needsSender({ from: "Writer", to: "Writer", text: "hi" }, NAMES)).toBe(false);
  });

  it("tells a refused sender why only where they could do something else", () => {
    const answer = (from: string, to: string, text = "hi") => {
      const r = routeTell({ from, to, text }, NAMES, { admin: false });
      return refusalAnswer(r, NAMES.find((n) => n.name === r.name));
    };
    expect(answer("tobin", "Writer")).toBe("Writer answers the server's team only.");
    expect(answer("tobin", "Testers")).toBe("Testers answers only the characters it was set up for.");
    expect(answer("tobin", "Closed")).toBe("Closed is not available right now.");
    expect(answer("tobin", "Nobody")).toBeUndefined();
    expect(answer("tobin", "Support", "")).toBeUndefined();
    expect(answer("Support", "Support")).toBeUndefined();
    expect(answer("tobin", "Support")).toBeUndefined();
  });
});

describe("saving a name", () => {
  it("keeps what a person asked for, tidied", () => {
    expect(checkName({ name: " Support ", mode: "Support", access: "everyone", greeting: " Hello. " }, RULES)).toEqual({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "Hello." });
    expect(checkName({ name: "Testers", mode: "qa", access: "list", characters: "Kira, tobin kira", on: false }, RULES)).toMatchObject({ characters: ["kira", "tobin"], on: false });
    // a list that is not asked for is not kept
    expect(checkName({ name: "Writer", mode: "author", access: "staff", characters: ["kira"] }, RULES).characters).toEqual([]);
  });

  it("refuses the developer mode for everyone, and allows it for staff or a list", () => {
    expect(() => checkName({ name: "Owner", mode: "developer", access: "everyone" }, RULES)).toThrow(NameProblem);
    expect(() => checkName({ name: "Owner", mode: "developer", access: "everyone" }, RULES)).toThrow(/holds every tool/);
    expect(checkName({ name: "Owner", mode: "developer", access: "staff" }, RULES).mode).toBe("developer");
    expect(checkName({ name: "Owner", mode: "developer", access: "list", characters: ["kira"] }, RULES).access).toBe("list");
  });

  it("refuses what is not a name, a mode, an access or a line", () => {
    const bad = (input: Record<string, unknown>) => expect(() => checkName({ name: "Support", mode: "support", access: "everyone", ...input }, RULES)).toThrow(NameProblem);
    bad({ name: "two words" });
    bad({ name: "x" });
    bad({ name: 5 });
    bad({ mode: "wizard" });
    bad({ access: "admins" });
    bad({ access: "list" });
    bad({ access: "list", characters: ["k1ra"] });
    bad({ greeting: "a\nb" });
    bad({ greeting: "x".repeat(201) });
  });
});

describe("a line of the inbox", () => {
  it("is a tell with a sender and text, and says where the sender stood when the line does", () => {
    expect(parseInboxLine('{"ts":"t","type":"tell","from":" kira ","to":"Support","text":"hi"}')).toEqual({ ts: "t", from: "kira", to: "Support", text: "hi" });
    expect(parseInboxLine('{"ts":"t","type":"tell","from":"kira","to":"Support","text":"hi","planet":"tatooine","x":3470.4,"z":-4850}')?.where).toBe("tatooine 3470 -4850");
    expect(parseInboxLine('{"ts":"t","type":"tell","from":"kira","text":"hi","planet":"naboo"}')?.where).toBe("naboo");
    expect(parseInboxLine('{"type":"login","from":"kira","text":"x"}')).toBeUndefined();
    expect(parseInboxLine("{torn")).toBeUndefined();
  });

  it("has the same key however often it is read, and another for another tell", () => {
    const a = { ts: "2026-12-16T12:00:00Z", from: "Kira", text: "hi" };
    expect(tellKey(a)).toBe(tellKey({ ...a, from: " kira " }));
    expect(tellKey(a)).not.toBe(tellKey({ ...a, text: "hi!" }));
    expect(tellKey(a)).not.toBe(tellKey({ ...a, ts: "2026-12-16T12:00:01Z" }));
    expect(tellKey(a)).toMatch(/^2026-12-16T12:00:00Z:kira:[0-9a-f]{16}$/);
  });

  it("reads who is staff out of what the game says of a character", () => {
    expect(parseStaffFlags("level=90 god=true admin=true")).toEqual({ god: true, admin: true });
    expect(parseStaffFlags("level=90 god=false")).toEqual({ god: false, admin: false });
  });
});
