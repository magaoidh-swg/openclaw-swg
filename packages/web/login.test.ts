import { describe, expect, it } from "vitest";
import { BUILDER_BRIDGE, BUILDER_TONE, bridgeWords, builderWords, DETACHING_BRIDGE, loginKept, loginNow, scriptsWords } from "../../apps/web/src/lib/login.ts";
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

  it("says whether the game takes the template's scripts off what the game master places, and warns for an older bridge (issue #267)", () => {
    const seven = bridgeWords({ text: "bridge 7, protocol 2, 40 verbs, eval off, the scripts of what it places detached", bridge: 7, hello: true, detached: true, lacks: [] });
    expect(seven?.scripts?.detached).toBe(true);
    expect(seven?.scripts?.text).toMatch(/^What the game master places as a world object or a prop has its template's scripts taken off by the game/);
    const six = bridgeWords({ text: "bridge 6, protocol 2, 40 verbs, eval off", bridge: 6, hello: true, detached: false, lacks: [] });
    expect(six?.scripts).toEqual({ detached: false, text: `This game runs bridge 6, which does not take a template's scripts off what the game master places: a placed object works as its template says, and this application's refusal of working templates is the only lock. Bridge ${DETACHING_BRIDGE} adds the second: update the game's scripts` });
    expect(scriptsWords({ hello: false, bridge: 0, detached: false })?.text).toMatch(/^This game runs bridge 0,/);
    // an older service says nothing of it: nothing is shown
    expect(bridgeWords({ text: "bridge 6", lacks: [] })?.scripts).toBeUndefined();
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
