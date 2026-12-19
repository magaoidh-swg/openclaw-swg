// Where a tell goes (route.ts), and how its line is read (tells.ts). Pure rules, no game.
import { describe, expect, it } from "vitest";
import { checkName, NameProblem, needsSender, onList, refusalAnswer, routeTell, turnMode, type TellName, type TellRules } from "./route.ts";
import { parseInboxLine, parseStaffFlags, tellKey } from "./tells.ts";
import { limitsOf, TURN_LIMITS_DEFAULT } from "./turns.ts";

const name = (over: Partial<TellName> & { name: string }): TellName => ({ mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: true, limits: limitsOf(undefined), ...over });
const NAMES = [name({ name: "Support" }), name({ name: "Writer", mode: "author", access: "staff" }), name({ name: "Testers", mode: "support", access: "list", characters: ["kira"] }), name({ name: "Closed", on: false })];
const RULES = { modes: ["developer", "qa", "support", "author"], ownerOnly: ["developer"], inside: ["support", "author"] };

describe("routing a tell", () => {
  it("routes a tell to a name everyone may use, whatever case the name was typed in", () => {
    expect(routeTell({ from: "Kira", to: "support", text: "my quest item is gone" }, NAMES)).toEqual({ decision: "routed", reason: "", name: "Support", mode: "support", note: "to Support (support), answered here" });
  });

  it("a name kept from before every name was answered here (#229) answers nothing and says nothing, and the game is not asked", () => {
    const kept = [...NAMES, name({ name: "Old", answers: false }), name({ name: "OldTeam", mode: "author", access: "staff", answers: false }), name({ name: "OldOff", answers: false, on: false })];
    const r = routeTell({ from: "kira", to: "Old", text: "hello?" }, kept);
    expect(r).toMatchObject({ decision: "refused", reason: "waiting", name: "Old", mode: "support" });
    expect(r.note).toContain("waits for a person to choose its mode and save it on the Agents page");
    expect(refusalAnswer(r, kept.find((n) => n.name === "Old"))).toBeUndefined();
    // switched off as well: still not a word, as before the update
    const off = routeTell({ from: "kira", to: "OldOff", text: "hello?" }, kept);
    expect(off.reason).toBe("off");
    expect(refusalAnswer(off, kept.find((n) => n.name === "OldOff"))).toBeUndefined();
    // nothing is asked of the game for a name that answers nothing
    expect(needsSender({ from: "tobin", to: "OldTeam", text: "hi" }, kept)).toBe(false);
    expect(routeTell({ from: "tobin", to: "OldTeam", text: "hi" }, kept).reason).toBe("waiting");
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
    // routed: nothing to refuse
    expect(answer("tobin", "Support")).toBeUndefined();
  });
});

describe("saving a name", () => {
  it("keeps what a person asked for, tidied", () => {
    expect(checkName({ name: " Support ", mode: "Support", access: "everyone", greeting: " Hello. " }, RULES)).toEqual({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "Hello.", answers: true, limits: TURN_LIMITS_DEFAULT });
    expect(checkName({ name: "Testers", mode: "support", access: "list", characters: "Kira, tobin kira", on: false }, RULES)).toMatchObject({ characters: ["kira", "tobin"], on: false });
    // a list that is not asked for is not kept
    expect(checkName({ name: "Writer", mode: "author", access: "staff", characters: ["kira"] }, RULES).characters).toEqual([]);
  });

  it("binds a name only to a mode the runner may run, answers every name saved, and keeps limits in range", () => {
    const inside = { ...RULES, inside: ["support"] };
    expect(checkName({ name: "Support", mode: "support", access: "everyone", limits: { calls: 10 } }, inside)).toMatchObject({ answers: true, limits: { ...TURN_LIMITS_DEFAULT, calls: 10 } });
    // there is no switch any more: a page or a program that still sends answers: false saves a name that is answered (#229)
    expect(checkName({ name: "Support", mode: "support", access: "everyone", answers: false }, inside).answers).toBe(true);
    // the developer's mode is never answered here, whoever may use the name
    expect(() => checkName({ name: "Owner", mode: "developer", access: "staff" }, inside)).toThrow(/cannot answer Owner in the developer mode: a name is bound to support. Choose one of them/);
    expect(() => checkName({ name: "Testers", mode: "qa", access: "list", characters: ["kira"] }, inside)).toThrow(NameProblem);
    expect(() => checkName({ name: "Support", mode: "support", access: "everyone" }, { ...RULES, inside: [] })).toThrow(/this server has no mode its runner can answer/);
    expect(() => checkName({ name: "Support", mode: "support", access: "everyone", limits: { seconds: 2 } }, inside)).toThrow("Seconds for one turn: a whole number from 30 to 900.");
  });

  it("says what a tell may start (#326): words only for a mode that has a words-only role, stories otherwise", () => {
    const words = { modes: ["gamemaster", "support", "narrator"], ownerOnly: [], inside: ["gamemaster", "support"], words: { gamemaster: "narrator" } };
    // stories is the default, and is not written out
    expect(checkName({ name: "Holocron", mode: "gamemaster", access: "everyone" }, words).starts).toBeUndefined();
    expect(checkName({ name: "Holocron", mode: "gamemaster", access: "everyone", starts: "stories" }, words).starts).toBeUndefined();
    expect(checkName({ name: "Holocron", mode: "gamemaster", access: "everyone", starts: "words" }, words).starts).toBe("words");
    expect(() => checkName({ name: "Support", mode: "support", access: "everyone", starts: "words" }, words)).toThrow(/Support cannot be set to words only: the support mode has no words-only part/);
    expect(() => checkName({ name: "Holocron", mode: "gamemaster", access: "everyone", starts: "quests" }, words)).toThrow(/stories \(stories and quests too\) or words/);
    // the narrator is no mode a name is bound to: it is not inside for a name
    expect(() => checkName({ name: "Chronicler", mode: "narrator", access: "everyone" }, words)).toThrow(/cannot answer Chronicler in the narrator mode/);
    // the role a turn runs as
    expect(turnMode({ mode: "gamemaster", starts: "words" }, words.words)).toBe("narrator");
    expect(turnMode({ mode: "gamemaster" }, words.words)).toBe("gamemaster");
    // words only where the mode has no words-only role: nothing runs, never the whole mode
    expect(turnMode({ mode: "support", starts: "words" }, words.words)).toBeUndefined();
  });

  it("refuses a mode for the team (staff) for everyone, and keeps a lowest admin level for a team's name", () => {
    const rules = { ...RULES, modes: [...RULES.modes, "staff"], staffOnly: ["staff"], inside: [...RULES.inside, "staff"] };
    expect(() => checkName({ name: "GM", mode: "staff", access: "everyone" }, rules)).toThrow(/so any player could ask it for credits/);
    expect(checkName({ name: "GM", mode: "staff", access: "staff", level: "15" }, rules)).toMatchObject({ mode: "staff", access: "staff", level: 15 });
    expect(checkName({ name: "GM", mode: "staff", access: "list", characters: "mira" }, rules).level).toBeUndefined();
    expect(checkName({ name: "GM", mode: "staff", access: "staff", level: 0 }, rules).level).toBeUndefined();
    expect(() => checkName({ name: "GM", mode: "staff", access: "staff", level: 500 }, rules)).toThrow(/a whole number from 0/);
  });

  it("asks a team's name for the game's admin level when it has one, and refuses what the game does not say", () => {
    const gm = [name({ name: "GM", mode: "staff", access: "staff", level: 20 })];
    const tell = { from: "mira", to: "GM", text: "teleport me" };
    expect(routeTell(tell, gm, { admin: true, level: 50 }).decision).toBe("routed");
    expect(routeTell(tell, gm, { admin: true, level: 10 })).toMatchObject({ decision: "refused", reason: "not_allowed", note: "GM answers admins of level 20 and above, and mira is level 10" });
    expect(routeTell(tell, gm, { admin: true }).note).toBe("GM answers admins of level 20 and above, and the game did not say mira's level: its bridge does not report admin levels yet");
    expect(routeTell(tell, [name({ name: "GM", mode: "staff", access: "staff" })], { admin: true }).decision).toBe("routed");
    // the level is the admin table's, read from inspect: never the character's level
    expect(parseStaffFlags("level=34 god=false admin=true")).toEqual({ god: false, admin: true });
    expect(parseStaffFlags("level=34 god=true admin=true adminLevel=50")).toEqual({ god: true, admin: true, adminLevel: 50 });
  });

  it("refuses the developer mode for everyone because it holds every tool, and for anyone else because no name leads to it", () => {
    expect(() => checkName({ name: "Owner", mode: "developer", access: "everyone" }, RULES)).toThrow(NameProblem);
    expect(() => checkName({ name: "Owner", mode: "developer", access: "everyone" }, RULES)).toThrow(/holds every tool/);
    expect(() => checkName({ name: "Owner", mode: "developer", access: "staff" }, RULES)).toThrow(/cannot answer Owner in the developer mode/);
    expect(() => checkName({ name: "Owner", mode: "developer", access: "list", characters: ["kira"] }, RULES)).toThrow(/cannot answer Owner in the developer mode/);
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

describe("the ruleset and the names (#324, #510)", () => {
  // Core3's Game master still has the mode id staff, and does nothing but requests: its names are held by forSelf
  const held = (over: Partial<TellRules> = {}): TellRules => ({ ruleset: "custom", forSelf: "team", adminLevel: "yes", forStaffModes: ["staff"], ...over });
  const gm = name({ name: "GM", mode: "staff", access: "staff" });
  const open = name({ name: "Genie", mode: "staff", access: "everyone" });
  const team = name({ name: "Helpdesk", mode: "support", access: "staff" });
  const rules = { ...RULES, modes: [...RULES.modes, "staff"], staffOnly: ["staff"], inside: [...RULES.inside, "staff"] };

  it("routes a tell to an agent that does nothing but requests only as widely as the ruleset lets it, and says why it does not", () => {
    const ask = { from: "mira", to: "GM", text: "teleport me" };
    // Official: nobody, whoever asks; the sender is told why
    const official = routeTell(ask, [gm], { admin: true }, held({ ruleset: "official", forSelf: "nobody", adminLevel: "no" }));
    expect(official).toMatchObject({ decision: "refused", reason: "ruleset", note: "GM's agent does nothing but requests, and this server's ruleset (Official) lets nobody ask for things for themselves" });
    expect(refusalAnswer(official, gm)).toBe("GM is not available on this server: its rules let nobody ask for things for themselves.");
    // the team: an admin is answered, a name kept for everyone is refused
    expect(routeTell(ask, [gm], { admin: true }, held()).decision).toBe("routed");
    expect(routeTell({ ...ask, to: "Genie" }, [open], {}, held())).toMatchObject({ reason: "ruleset", note: "Genie's agent does nothing but requests, the name is for everyone, and this server's ruleset (Custom) lets the team alone ask for things for themselves" });
    // Developer: everyone, as widely as the name's own access, which may be narrower
    const loose = held({ ruleset: "developer", forSelf: "everyone" });
    expect(routeTell({ from: "kira", to: "Genie", text: "give me a speeder" }, [open], {}, loose).decision).toBe("routed");
    expect(routeTell({ from: "kira", to: "GM", text: "teleport me" }, [gm], { admin: false }, loose)).toMatchObject({ reason: "not_allowed" });
    // with no ruleset given (a test of the routing alone), nothing is held by it
    expect(routeTell(ask, [gm], { admin: true }).decision).toBe("routed");
  });

  it("routes a tell to the Game master that also tells stories under every ruleset: the service refuses each request by its rule", () => {
    const merged = name({ name: "gm", mode: "gamemaster", access: "everyone" });
    for (const forSelf of ["nobody", "team", "everyone"] as const) {
      expect(routeTell({ from: "kira", to: "gm", text: "give me a speeder" }, [merged], {}, held({ forSelf, forStaffModes: [] })).decision).toBe("routed");
    }
  });

  it("answers a tell to an agent that is not in the game with where it is reached (#510)", () => {
    const external = { author: { name: "Writer", reached: "works in this server's web application (the Studio)" } };
    // the agent's own name, which no name of the game holds
    const own = routeTell({ from: "kira", to: "Writer", text: "write me a quest" }, NAMES.filter((n) => n.mode !== "author"), {}, held({ external }));
    expect(own).toMatchObject({ decision: "refused", reason: "external", note: "Writer cannot receive in-game tells. Writer works in this server's web application (the Studio)." });
    expect(refusalAnswer(own, undefined)).toBe("Writer is not in the game: Writer works in this server's web application (the Studio).");
    // a name kept from before, bound to it
    const kept = name({ name: "Scribe", mode: "author", access: "everyone" });
    const r = routeTell({ from: "kira", to: "Scribe", text: "hello" }, [kept], {}, held({ external }));
    expect(r).toMatchObject({ reason: "external", name: "Scribe", mode: "author" });
    expect(refusalAnswer(r, kept)).toBe("Scribe is not in the game: Writer works in this server's web application (the Studio).");
    // any other name is as before
    expect(routeTell({ from: "kira", to: "Nobody", text: "hi" }, NAMES, {}, held({ external })).reason).toBe("no_name");
  });

  it("knows a character on a name's own list as the team for it, and never reads the team from a name's access (#510)", () => {
    const crew = name({ name: "Crew", mode: "gamemaster", access: "list", characters: ["kira"] });
    expect(onList(crew, "Kira")).toBe(true);
    expect(onList(crew, "tobin")).toBe(false);
    // a name for the game's admins says nothing of the character: the game is asked on the call that needs it
    expect(onList(gm, "kira")).toBe(false);
    expect(onList(open, "kira")).toBe(false);
    expect(onList(undefined, "kira")).toBe(false);
  });

  it("under 'the admin level counts: no' refuses a tell to a name for the team, other than one held by forSelf", () => {
    const no = held({ adminLevel: "no" });
    const r = routeTell({ from: "mira", to: "Helpdesk", text: "help" }, [team], { admin: true }, no);
    expect(r).toMatchObject({ reason: "ruleset", note: "Helpdesk is for the game's admins only, and under this server's ruleset (Custom) every name is for everyone: a name for the team would give the team a way players do not have" });
    expect(refusalAnswer(r, team)).toBe("Helpdesk is not available on this server: its rules give the team no way players do not have.");
    expect(routeTell({ from: "kira", to: "Support", text: "help" }, NAMES, {}, no).decision).toBe("routed");
    expect(routeTell({ from: "mira", to: "GM", text: "heal me" }, [gm], { admin: true }, no).decision).toBe("routed");
  });

  it("saves a name of an agent that does nothing but requests only as widely as forSelf lets it, and a name for the team only while the admin level counts", () => {
    expect(() => checkName({ name: "GM", mode: "staff", access: "staff" }, { ...rules, forSelf: "nobody" })).toThrow("GM cannot be bound to the staff mode: it does nothing but what a player asks for themselves, and this server's ruleset lets nobody ask for that (the Rules page). Choose another agent, or change the ruleset first.");
    expect(() => checkName({ name: "GM", mode: "staff", access: "everyone" }, { ...rules, forSelf: "team" })).toThrow(/so any player could ask it for credits/);
    expect(checkName({ name: "Genie", mode: "staff", access: "everyone" }, { ...rules, forSelf: "everyone" })).toMatchObject({ mode: "staff", access: "everyone" });
    // narrower than the ruleset is the name's own choice
    expect(checkName({ name: "GM", mode: "staff", access: "staff" }, { ...rules, forSelf: "everyone" }).access).toBe("staff");
    expect(() => checkName({ name: "Helpdesk", mode: "support", access: "staff" }, { ...rules, adminLevel: "no" })).toThrow(/Under this server's ruleset every name is for everyone/);
    expect(checkName({ name: "Support", mode: "support", access: "everyone" }, { ...rules, adminLevel: "no" }).access).toBe("everyone");
  });
});
