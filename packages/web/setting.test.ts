// The setting the Server lore page offers to a server that has none (#335, apps/web/src/lib/setting.ts).
import { describe, expect, it } from "vitest";
import { checkContent } from "../core/content.ts";
import { everyoneKnows } from "../core/voice-world.ts";
import type { Content } from "../core/store.ts";
import { offersSetting, STARTING_SETTING } from "../../apps/web/src/lib/setting.ts";

describe("the starting setting", () => {
  it("is offered while the lore has no setting at all, approved or not", () => {
    expect(offersSetting([])).toBe(true);
    expect(offersSetting(["theme", "cast"])).toBe(true);
    expect(offersSetting(["theme", "setting"])).toBe(false);
  });

  it("is an entry the service saves as it stands, for everywhere, and fits what a character is told", () => {
    const saved = checkContent({ ...STARTING_SETTING }, "the-galaxy-0000");
    expect(saved).toMatchObject({ kind: "setting", title: STARTING_SETTING.title });
    expect(saved.scope).toBeUndefined();
    // the whole of it reaches a character: it is shorter than the block's cap
    const told = everyoneKnows([{ ...saved, state: "approved", created: "", updated: "", version: 1, author: "person" } as Content], "tatooine");
    expect(told).toContain("Lord Darth Vader is the Emperor's enforcer");
    expect(told).toContain("the Emperor's secrets.");
  });
});
