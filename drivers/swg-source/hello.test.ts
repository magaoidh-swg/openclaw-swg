import { describe, expect, it } from "vitest";
import { BRIDGE_METHODS } from "./bridge.ts";
import { answers, asksOk, BRIDGE_ANSWERS_SINCE, BRIDGE_NEWEST, BRIDGE_SINCE, bridgeCheck, bridgeSummary, bridgeZero, builderSummary, FINAL_TEN, finalTenLacks, hasVerb, lacking, missingAnswer, missingVerb, parseHello, requiredSentence, speaksRequired } from "./hello.ts";

const BOOT = "2026-12-16T06:00:00.000000000Z";
/** What bridge 10's final scripts add to hello (#566): without them a bridge 10 is spoken to as an older one. */
const FINAL = " scripted=refuse payout=loot:none,xp:stock handbackClean=1 handbackMode=0 askEnds=1 gcwPending=1 leaseOpens=1";
const HELLO = "protocol=2 bridge=1 verbs=act,actor,ask,hello,map,motd,news,ping,resource,waypoint,world eval=0 scene=naboo";

describe("what the bridge says it is", () => {
  it("every verb this service can call has the bridge version that first had it", () => {
    expect(Object.keys(BRIDGE_SINCE).sort()).toEqual([...BRIDGE_METHODS].sort());
    for (const verb of ["hello", "ask", "map", "waypoint", "motd", "news", "resource"] as const) expect(BRIDGE_SINCE[verb]).toBe(1);
    for (const verb of ["ping", "grant", "world", "chronicle", "eval"] as const) expect(BRIDGE_SINCE[verb]).toBe(0);
    // the place check without eval (issue #138) is specified for the game side as a later bridge
    expect(BRIDGE_SINCE.place).toBe(3);
    // a shipped holiday started and stopped (issue #154) is specified for the game's bridge 4
    expect(BRIDGE_SINCE.holiday).toBe(4);
    // a lair, the game's own hunting ground (issue #226), and the weather (issue #213)
    expect(BRIDGE_SINCE.lair).toBe(5);
    expect(BRIDGE_SINCE.weather).toBe(3);
    // what place's line of sight answers from bridge 6 (issue #238) is a later answer of a verb, not a verb
    expect(BRIDGE_ANSWERS_SINCE.placeSight).toBe(6);
    // bridge 7's detached=1 is gone: bridge 10 refuses a template with scripts of its own instead (scripted=refuse, #566)
    expect("detached" in BRIDGE_ANSWERS_SINCE).toBe(false);
    // a message with an OK button only, and the character builder in hello, from bridge 8 (issues #313, #267): answers, not verbs
    expect(BRIDGE_ANSWERS_SINCE.askOk).toBe(8);
    expect(BRIDGE_ANSWERS_SINCE.builder).toBe(8);
    expect(BRIDGE_ANSWERS_SINCE.questSignal).toBe(9);
    // the countdown bar and the war score read, from bridge 9 (issues #396, #499): timer_close is a verb, the others answers
    expect(BRIDGE_SINCE.timer_close).toBe(9);
    expect(BRIDGE_ANSWERS_SINCE.narrateTimer).toBe(9);
    expect(BRIDGE_ANSWERS_SINCE.gcwStatus).toBe(9);
    // an edition that ends by itself (news set ttl) and news action=get, from bridge 9 (issue #394): an answer, not a verb
    expect(BRIDGE_ANSWERS_SINCE.newsEnds).toBe(9);
    // bridge 10 (#539, #540, #542, #556, #558, #549, #538): the lease, interests, effects, what the bridge left; react's only and hello's lease
    for (const verb of ["lease", "interest", "effect", "handback"] as const) expect(BRIDGE_SINCE[verb]).toBe(10);
    expect(BRIDGE_ANSWERS_SINCE.reactOnly).toBe(10);
    expect(BRIDGE_ANSWERS_SINCE.helloLease).toBe(10);
    expect(BRIDGE_NEWEST).toBe(10);
  });

  it("reads builder= and builderCredits= from bridge 8's hello, and knows nothing of them from an older one (issue #267)", () => {
    const tail = "protocol=2 bridge=8 verbs=hello,place,prop,world eval=0 scene=naboo";
    const on = parseHello(`${tail} builder=1 builderCredits=1`, BOOT);
    expect(on).toMatchObject({ bridge: 8, builder: true, builderCredits: true });
    expect(on && builderSummary(on)).toBe("the character builder ON, handing out credits");
    expect(on && bridgeSummary(on)).toMatch(/^bridge 8, protocol 2, 4 verbs, eval off, the character builder ON, handing out credits; not in this game: /);
    const noCredits = parseHello(`${tail} builder=1 builderCredits=0`, BOOT);
    expect(noCredits && builderSummary(noCredits)).toBe("the character builder ON (no credits)");
    const off = parseHello(`${tail} builder=0 builderCredits=0`, BOOT);
    expect(off).toMatchObject({ builder: false, builderCredits: false });
    expect(off && builderSummary(off)).toBe("the character builder off");
    // bridge 7 does not say: not known, and nothing is said of it
    const seven = parseHello("protocol=2 bridge=7 verbs=hello,world eval=0 detached=1", BOOT);
    expect(seven?.builder).toBeUndefined();
    expect(seven?.builderCredits).toBeUndefined();
    expect(seven && builderSummary(seven)).toBeUndefined();
    expect(seven && bridgeSummary(seven)).not.toContain("builder");
    // a value that is neither 0 nor 1 is not read
    expect(parseHello(`${tail} builder=yes`, BOOT)?.builder).toBeUndefined();
  });

  it("shows a story's message with an OK button only on bridge 8 or later (issue #313)", () => {
    const at = (bridge: number) => parseHello(`protocol=2 bridge=${bridge} verbs=ask,hello eval=0`, BOOT);
    expect(asksOk(at(8))).toBe(true);
    expect(asksOk(at(9))).toBe(true);
    expect(asksOk(at(7))).toBe(false);
    expect(asksOk(bridgeZero(BOOT))).toBe(false);
    expect(asksOk(undefined)).toBe(false);
  });

  it("reads bridge 10's final hello: scripted=refuse, payout, handbackClean and handbackMode, and speaks only to it (issue #566)", () => {
    const final = "protocol=2 bridge=10 verbs=hello,handback,prop,world eval=0 scene=tatooine scripted=refuse lease=1 leaseLeft=900 interestCap=8 reserved=gm:1,support:1 payout=loot:none,xp:stock handbackClean=1 handbackMode=0 askEnds=1 gcwPending=1 leaseOpens=1";
    const ten = parseHello(final, BOOT);
    expect(ten).toMatchObject({ bridge: 10, scripted: "refuse", payout: { loot: "none", xp: "stock" }, handbackClean: true, handbackMode: false });
    expect(ten && finalTenLacks(ten)).toEqual([]);
    expect(speaksRequired(ten)).toBe(true);
    expect(ten && bridgeSummary(ten)).toContain("a template with scripts of its own refused, what it places pays no loot and the game's own experience unless a call says otherwise");
    // handback mode on the game server that answered is said in the summary and in the check
    const mode = parseHello(final.replace("handbackMode=0", "handbackMode=1"), BOOT);
    expect(mode?.handbackMode).toBe(true);
    expect(mode && bridgeSummary(mode)).toContain("IN HANDBACK MODE on the game server that answered (handback action=resume ends it)");
    expect(bridgeCheck(mode).lines).toContain("handback mode: ON on the game server that answered (every character who logs in there is cleaned; handback action=resume ends it)");
    expect(bridgeCheck(ten).lines).toContain("placed creatures pay by default: loot none, experience stock");
    // a bridge 10 from before its final scripts (detached=1, no payout, no clean) is refused as an older one
    const early = parseHello("protocol=2 bridge=10 verbs=hello,handback,prop,world eval=0 scene=tatooine detached=1 lease=1 leaseLeft=900 interestCap=8 reserved=gm:1,support:1", BOOT);
    expect(early && finalTenLacks(early)).toEqual([`scripted=${FINAL_TEN.scripted}`, "payout=loot:none,xp:stock", "handbackClean=1", "askEnds=1", "gcwPending=1", "leaseOpens=1"]);
    expect(speaksRequired(early)).toBe(false);
    expect(early && requiredSentence(early)).toBe("this service speaks GM bridge 10; the game runs bridge 10 from before its final scripts (its hello does not answer scripted=refuse payout=loot:none,xp:stock handbackClean=1 askEnds=1 gcwPending=1 leaseOpens=1): install the bridge release gm-bridge-10, compile, and restart the game");
    expect(bridgeCheck(early).ok).toBe(false);
    expect(bridgeCheck(early).lines).toContain("missing: scripted=refuse in hello (the final scripts of GM bridge 10)");
    // windows that end and the war score's pending grants (swgsource-dsrc pull request 34): a bridge 10 without them is too old, in one sentence
    expect(ten).toMatchObject({ askEnds: true, gcwPending: true });
    const noEnds = parseHello(final.replace(" askEnds=1 gcwPending=1 leaseOpens=1", ""), BOOT);
    expect(noEnds && finalTenLacks(noEnds)).toEqual(["askEnds=1", "gcwPending=1", "leaseOpens=1"]);
    expect(speaksRequired(noEnds)).toBe(false);
    expect(noEnds && requiredSentence(noEnds)).toBe("this service speaks GM bridge 10; the game runs bridge 10 from before its final scripts (its hello does not answer askEnds=1 gcwPending=1 leaseOpens=1): install the bridge release gm-bridge-10, compile, and restart the game");
    const noPending = parseHello(final.replace(" gcwPending=1", ""), BOOT);
    expect(noPending && finalTenLacks(noPending)).toEqual(["gcwPending=1"]);
    expect(bridgeCheck(noPending).lines).toContain("missing: gcwPending=1 in hello (the final scripts of GM bridge 10)");
    // windows that open only under a live lease (swgsource-dsrc pull request 35): required too
    const noOpens = parseHello(final.replace(" leaseOpens=1", ""), BOOT);
    expect(ten?.leaseOpens).toBe(true);
    expect(noOpens && finalTenLacks(noOpens)).toEqual(["leaseOpens=1"]);
    expect(speaksRequired(noOpens)).toBe(false);
    // a payout this service does not know is a lack too, and words it does not read are left out
    const other = parseHello(final.replace("payout=loot:none,xp:stock", "payout=loot:stock,xp:stock"), BOOT);
    expect(other && finalTenLacks(other)).toEqual(["payout=loot:none,xp:stock"]);
    expect(parseHello(final.replace("payout=loot:none,xp:stock", "payout=whatever"), BOOT)?.payout).toBeUndefined();
    // an older bridge says none of it
    const seven = parseHello("protocol=2 bridge=7 verbs=hello,place,prop,world eval=0 scene=naboo detached=1", BOOT);
    expect(seven?.scripted).toBeUndefined();
    expect(seven?.payout).toBeUndefined();
    expect(speaksRequired(seven)).toBe(false);
    expect(seven && requiredSentence(seven)).toBe("this service speaks GM bridge 10; the game runs bridge 7: install the bridge release gm-bridge-10, compile, and restart the game");
  });

  it("reads a later answer of a verb only from a game whose hello reports that bridge or later", () => {
    const at = (bridge: number) => parseHello(`protocol=2 bridge=${bridge} verbs=hello,place eval=0`, BOOT);
    expect(answers(at(6), "placeSight")).toBe(true);
    expect(answers(at(7), "placeSight")).toBe(true);
    expect(answers(at(5), "placeSight")).toBe(false);
    expect(answers(bridgeZero(BOOT), "placeSight")).toBe(false);
    expect(answers(undefined, "placeSight")).toBe(false);
  });

  it("lacks the verb place only when its eval is off: with eval the place check asks through it", () => {
    const on = parseHello("protocol=2 bridge=1 verbs=ask,hello,map,motd,news,waypoint eval=1", BOOT);
    const off = parseHello("protocol=2 bridge=1 verbs=ask,hello,map,motd,news,waypoint eval=0", BOOT);
    expect(on && lacking(on).map((l) => l.verb)).not.toContain("place");
    expect(off && lacking(off).find((l) => l.verb === "place")).toEqual({ verb: "place", since: 3, use: "the place check without eval, and a line of sight from a character" });
  });

  it("reads a hello reply: protocol, version, verbs, eval and the planet that answered", () => {
    const info = parseHello(HELLO, BOOT);
    expect(info).toMatchObject({ boot: BOOT, hello: true, protocol: 2, bridge: 1, eval: false, scene: "naboo" });
    expect(info?.verbs).toContain("resource"); // a verb this service does not use yet is kept as the game said it
    expect(info && hasVerb(info, "ask")).toBe(true);
    expect(info && hasVerb(info, "grant")).toBe(false); // the game's own list decides, not the table
    // what is not a hello reply says nothing about the bridge
    expect(parseHello("accepted", BOOT)).toBeUndefined();
    expect(parseHello("protocol=2 bridge=1 verbs= eval=1", BOOT)).toBeUndefined();
    expect(parseHello("protocol=2 bridge=x verbs=ping", BOOT)).toBeUndefined();
    // a field the game did not give stays unknown
    expect(parseHello("bridge=3 verbs=ping,hello", BOOT)).toEqual({ boot: BOOT, hello: true, protocol: 2, bridge: 3, verbs: ["hello", "ping"] });
  });

  it("a game that does not answer hello is bridge 0: everything from before the version, and nothing after", () => {
    const zero = bridgeZero(BOOT);
    expect(zero).toMatchObject({ hello: false, bridge: 0 });
    expect(zero.verbs).toEqual(BRIDGE_METHODS.filter((v) => BRIDGE_SINCE[v] === 0));
    expect(lacking(zero).map((l) => l.verb)).toEqual(["news", "hello", "ask", "map", "waypoint", "motd", "resource", "holiday", "weather", "lair", "timer_close", "lease", "interest", "effect", "handback"]);
  });

  it("a missing verb is one sentence that names both versions: on an older bridge, the bridge this service speaks", () => {
    expect(missingVerb("ask", bridgeZero(BOOT))).toBe("this service speaks GM bridge 10; the game runs bridge 0 (no hello): install the bridge release gm-bridge-10, compile, and restart the game");
    const one = parseHello("protocol=2 bridge=1 verbs=ping,hello", BOOT);
    expect(one && missingVerb("motd", one)).toBe("this service speaks GM bridge 10; the game runs bridge 1: install the bridge release gm-bridge-10, compile, and restart the game");
    // a bridge that says it is new enough and still lacks the verb: its scripts were changed, so the verb is named
    const odd = parseHello(`protocol=2 bridge=10 verbs=ping,hello${FINAL}`, BOOT);
    expect(odd && missingVerb("motd", odd)).toBe('this needs the bridge verb "motd" (in bridge 1 and later); the game runs bridge 10: update the game\'s scripts');
  });

  it("status gets one line: the bridge, and what this service uses that the game lacks", () => {
    const full = parseHello(`protocol=2 bridge=1 verbs=${BRIDGE_METHODS.join(",")} eval=1 scene=tatooine`, BOOT);
    expect(full && bridgeSummary(full)).toBe(`bridge 1, protocol 2, ${BRIDGE_METHODS.length} verbs, eval on`);
    expect(bridgeSummary(bridgeZero(BOOT))).toMatch(/^bridge 0 \(the game does not answer hello: its scripts are from before the bridge carried a version\); not in this game: the news on NewsNet terminals; .*the login message; how rich the ground is in a resource type \(resources density and richest\); a shipped holiday started and stopped on an event's dates; a planet's weather held as a world change; a lair, the game's own hunting ground, held as a world change; the countdown bar \(narrate how=timer and how=timer_close\); the lease .*; the list of what the bridge left that the game keeps \(handback\) \(bridge 10 has them: update the game's scripts\)$/);
  });

  it("a later answer of a verb is refused on an older bridge in one sentence that names both versions (issues #396, #499)", () => {
    const eight = parseHello(`protocol=2 bridge=8 verbs=${BRIDGE_METHODS.filter((v) => v !== "timer_close").join(",")} eval=0`, BOOT);
    const nine = parseHello(`protocol=2 bridge=9 verbs=${BRIDGE_METHODS.join(",")} eval=0`, BOOT);
    expect(eight && answers(eight, "narrateTimer")).toBe(false);
    expect(eight && answers(eight, "gcwStatus")).toBe(false);
    expect(nine && answers(nine, "narrateTimer") && answers(nine, "gcwStatus")).toBe(true);
    // on a bridge older than the one this service speaks, the one sentence
    expect(eight && missingAnswer("narrate how=timer", "narrateTimer", eight)).toBe("this service speaks GM bridge 10; the game runs bridge 8: install the bridge release gm-bridge-10, compile, and restart the game");
    expect(eight && missingVerb("timer_close", eight)).toBe("this service speaks GM bridge 10; the game runs bridge 8: install the bridge release gm-bridge-10, compile, and restart the game");
  });
});

describe("the bridge check (--bridge-check)", () => {
  const all = [...BRIDGE_METHODS].sort().join(",");
  it("is ok for the newest bridge with every verb, and names the version and the verbs", () => {
    const info = parseHello(`protocol=2 bridge=${BRIDGE_NEWEST} verbs=${all} eval=0 scene=naboo${FINAL}`, BOOT);
    const r = bridgeCheck(info);
    expect(r.ok).toBe(true);
    expect(r.lines[0]).toBe(`installed: GM bridge ${BRIDGE_NEWEST}, protocol 2`);
    expect(r.lines).toContain("eval: off");
    expect(r.lines.at(-1)).toBe("ok: the game has everything this service uses");
    // a hello that does not say whether the character builder is on (bridge 7 or older): no line
    expect(r.lines.some((l) => l.startsWith("character builder"))).toBe(false);
  });

  it("says whether the game was started with the character builder on, from bridge 8 (issue #267)", () => {
    const at = (fields: string) => bridgeCheck(parseHello(`protocol=2 bridge=${BRIDGE_NEWEST} verbs=${all} eval=0 scene=naboo${FINAL} ${fields}`, BOOT));
    expect(at("builder=1 builderCredits=1").lines).toContain("character builder: ON ([CharacterBuilder] builderEnabled): any player at a builder terminal, or holding a blue frog, takes items and skills, and credits (creditsEnabled)");
    expect(at("builder=1 builderCredits=0").lines).toContain("character builder: ON ([CharacterBuilder] builderEnabled): any player at a builder terminal, or holding a blue frog, takes items and skills");
    expect(at("builder=0 builderCredits=0").lines).toContain("character builder: off");
    // it is a warning, not a missing part: the check is still ok
    expect(at("builder=1 builderCredits=1").ok).toBe(true);
  });

  it("is not ok for an older bridge, naming each missing verb with its version, and says what to install", () => {
    const r = bridgeCheck(parseHello(HELLO, BOOT));
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toBe("installed: GM bridge 1, protocol 2");
    expect(r.lines).toContain(`missing: lair (GM bridge ${BRIDGE_SINCE.lair}): a lair, the game's own hunting ground, held as a world change`);
    expect(r.lines.at(-1)).toBe(`not complete: install GM bridge ${BRIDGE_NEWEST} (the release gm-bridge-${BRIDGE_NEWEST}), compile, and restart the game`);
    // every verb but a later answer of one: still not the newest
    expect(bridgeCheck(parseHello(`protocol=2 bridge=${BRIDGE_NEWEST - 1} verbs=${all} eval=0`, BOOT)).ok).toBe(false);
  });

  it("says so for a game with no hello, another protocol, or no answer", () => {
    expect(bridgeCheck(bridgeZero(BOOT)).lines[0]).toMatch(/GM bridge 0 .*or none/);
    const other = bridgeCheck(parseHello(`protocol=3 bridge=${BRIDGE_NEWEST} verbs=${all}`, BOOT));
    expect(other.ok).toBe(false);
    expect(other.lines).toContain("the game speaks protocol 3; this service speaks 2: install the bridge release that matches this service");
    expect(bridgeCheck(undefined)).toEqual({ ok: false, lines: [expect.stringMatching(/^the game does not answer/)] });
  });
});
