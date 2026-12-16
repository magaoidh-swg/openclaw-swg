// Where an address's `#name` points (apps/web/src/lib/anchor.ts): the Modes and Agents pages scroll
// to that card once their data has drawn it.
import { describe, expect, it } from "vitest";
import { anchorOf } from "../../apps/web/src/lib/anchor.ts";

describe("the anchor of an address", () => {
  it("is the id the hash names", () => {
    expect(anchorOf("#qa")).toBe("qa");
    expect(anchorOf("qa")).toBe("qa");
    expect(anchorOf("#game_master")).toBe("game_master");
    expect(anchorOf("#a%20b")).toBe("a b");
  });

  it("is nothing for an empty hash, and the text itself for one that does not decode", () => {
    expect(anchorOf("")).toBeUndefined();
    expect(anchorOf("#")).toBeUndefined();
    expect(anchorOf("#100%")).toBe("100%");
  });
});
