import { describe, expect, it } from "vitest";
import { BUILDER_BRIDGE, BUILDER_TONE, bridgeWords, builderWords, HANDBACK_MODE_WORDS, loginKept, loginNow, payoutLine, scriptsWords } from "../../apps/web/src/lib/login.ts";
import { builderFitsRules } from "../../apps/web/src/lib/rules.ts";
import { webRuleset } from "../core/ruleset-now.ts";
import { OFFICIAL, PRESETS } from "../core/ruleset.ts";
import { CUSTOM_BASE } from "../core/ruleset.fixture.ts";

describe("the login message card of the News page", () => {
  it("says what players read at login, or why that cannot be said", () => {
    expect(loginNow({ has: true, arc: false, game: { set: true, text: "Restart at 20:00 UTC." } })).toBe('Players read at login: "Restart at 20:00 UTC."');
    expect(loginNow({ has: true, arc: false, game: { set: false } })).toBe("No login message is set: players read the game's own welcome line.");
    const missing = "The login message cannot be set on this game: this needs bridge 1; the game runs bridge 0 (no hello): update the game's scripts.";
    expect(loginNow({ has: false, arc: false, missing })).toBe(missing);
    expect(loginNow({ has: false, arc: true })).toBe("The login message cannot be read now.");
  });

  it("says who set the message the service remembers", () => {
    expect(loginKept({ text: "x", at: "2026-12-16T12:00:00Z", by: "operator", source: "hand" })).toBe("Set by a person on this page,");
    expect(loginKept({ text: "x", at: "2026-12-16T12:00:00Z", by: "Holocron", source: "hand" })).toBe("Set by Holocron,");
    expect(loginKept({ text: "x", at: "2026-12-16T12:00:00Z", by: "service", source: "arc:the-war-ab12:0" })).toBe("Set by the switch below for a running arc's phase,");
  });
});

describe("the bridge line of the Now page", () => {
  it("says what the bridge is, and lists what the game lacks with the version that has it", () => {
    expect(bridgeWords(undefined)).toBeUndefined();
    expect(bridgeWords({ text: "bridge 1, protocol 2, 32 verbs, eval on", lacks: [] })).toEqual({ text: "bridge 1, protocol 2, 32 verbs, eval on", lacks: [] });
    expect(bridgeWords({ text: "bridge 0 (the game does not answer hello); not in this game: the login message (bridge 1 has it: update the game's scripts)", lacks: [{ use: "the login message", since: 1 }] })).toEqual({
      text: "bridge 0 (the game does not answer hello)",
      lacks: ["the login message"],
      needs: 1,
    });
  });

  it("says that the game refuses a template with scripts of its own, what a placed creature pays, and warns of handback mode (GM bridge 10, issue #566)", () => {
    const ten = bridgeWords({ text: "bridge 10, protocol 2, 44 verbs, eval off", bridge: 10, hello: true, scripted: "refuse", payout: { loot: "none", xp: "stock" }, handbackMode: false, lacks: [] });
    expect(ten?.scripts?.refused).toBe(true);
    expect(ten?.scripts?.text).toMatch(/^The game refuses a world object or a prop whose template has scripts of its own, unless the game master keeps them/);
    expect(ten?.payout).toBe("A creature the game master places drops no loot and gives the game's own combat experience, unless the call says otherwise (its own loot is a gift, held by the ruleset like one)");
    expect(ten?.handback).toBeUndefined();
    expect(bridgeWords({ text: "bridge 10", scripted: "refuse", handbackMode: true, lacks: [] })?.handback).toBe(HANDBACK_MODE_WORDS);
    expect(payoutLine({ loot: "stock", xp: "none" })).toMatch(/^A creature the game master places drops its own loot and gives no experience/);
    expect(scriptsWords({ scripted: "detach" })).toEqual({ refused: false, text: 'The game says it does "detach" with a template\'s scripts, which this service does not know: update the game\'s scripts to GM bridge 10' });
    // an older service, or an older bridge, says nothing of it: nothing is shown
    expect(bridgeWords({ text: "bridge 6", lacks: [] })?.scripts).toBeUndefined();
    expect(bridgeWords({ text: "bridge 6", lacks: [] })?.payout).toBeUndefined();
  });
});

describe("the character builder's line of Home", () => {
  it("warns when the game was started with the character builder on, the most when it hands out credits, and says not known on an older bridge (issue #267)", () => {
    const credits = builderWords({ bridge: 8, hello: true, builder: true, builderCredits: true });
    expect(credits?.level).toBe("credits");
    expect(credits?.text).toMatch(/^This game was started with the character builder switched on, and it hands out credits: any player who reaches a builder terminal, or holds a blue frog, can take credits, items and skills/);
    expect(credits?.text).toContain("Switch [CharacterBuilder] builderEnabled off");
    const on = builderWords({ bridge: 8, hello: true, builder: true, builderCredits: false });
    expect(on?.level).toBe("on");
    expect(on?.text).toContain("It hands out no credits");
    expect(builderWords({ bridge: 8, hello: true, builder: false, builderCredits: false })?.level).toBe("off");
    const seven = builderWords({ bridge: 7, hello: true });
    expect(seven).toEqual({ level: "unknown", text: `Whether this game was started with the character builder switched on is not known: bridge ${BUILDER_BRIDGE} reports it, and this game runs bridge 7. Look at [CharacterBuilder] builderEnabled in the game's configuration` });
    expect(builderWords({ bridge: 0, hello: false })?.text).toContain("this game runs bridge 0");
    // the game is down, or an older service: nothing is shown
    expect(builderWords(undefined)).toBeUndefined();
    // the strongest tone is for credits
    expect(BUILDER_TONE.credits).toContain("red");
    expect(BUILDER_TONE.on).toContain("amber");
  });

  it("warns under Official and a strict Custom, and not under Personal or Testing, which fit the builder (#511)", () => {
    const on = { bridge: 8, hello: true, builder: true, builderCredits: true };
    const level = (ruleset: "official" | "personal" | "testing" | "custom", switches = ruleset === "custom" ? CUSTOM_BASE : PRESETS[ruleset]) => builderWords(on, builderFitsRules(webRuleset({ ruleset, switches, from: "saved" })))?.level;
    expect([level("official"), level("personal"), level("testing"), level("custom")]).toEqual(["credits", "fits", "fits", "credits"]);
    // a Custom that lets every player ask for themselves and gives when asked fits it too
    expect(level("custom", { ...CUSTOM_BASE, forSelf: "everyone" })).toBe("fits");
    expect(level("custom", { ...OFFICIAL, forSelf: "everyone" })).toBe("credits");
    const fits = builderWords(on, true);
    expect(fits?.text).toBe("This game was started with the character builder switched on, and it hands out credits. That fits this server's rules: every player may ask for themselves, and gifts are given when asked");
    expect(BUILDER_TONE.fits).toBe("text-muted-foreground");
    // a builder that is off, or not known, reads the same whatever the rules; a ruleset that could not be read warns
    expect(builderWords({ ...on, builder: false }, true)?.level).toBe("off");
    expect(builderWords({ bridge: 7, hello: true }, true)?.level).toBe("unknown");
    expect(builderWords(on, builderFitsRules(undefined))?.level).toBe("credits");
  });
});
