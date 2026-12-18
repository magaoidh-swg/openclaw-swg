// The Studio's conversation behind a form's box (apps/web/src/lib/form-ask.ts, #480): when a box asks in the one
// it has, and when it makes a new one.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { askIn, FORM_ASK_REUSED_MS } from "../../apps/web/src/lib/form-ask.ts";

const HOUR = 60 * 60 * 1000;

describe("the conversation a form's box asks in", () => {
  it("is the one it has while its last ask is recent, so that a second ask knows the first", () => {
    const at = Date.UTC(2027, 0, 8, 18);
    expect(askIn(undefined, at)).toBeUndefined();
    expect(askIn({ id: "c1", at }, at + 5 * 60 * 1000)).toBe("c1");
    expect(askIn({ id: "c1", at }, at + FORM_ASK_REUSED_MS - 1)).toBe("c1");
  });

  it("is a new one once the last ask is long ago: the Studio forgets a form's conversation after a day", () => {
    const at = Date.UTC(2027, 0, 8, 18);
    expect(askIn({ id: "c1", at }, at + FORM_ASK_REUSED_MS)).toBeUndefined();
    expect(askIn({ id: "c1", at }, at + 30 * HOUR)).toBeUndefined();
  });

  it("gives up a conversation well before the Studio forgets it", () => {
    const forms = readFileSync(new URL("../../apps/studio/src/studio/forms.py", import.meta.url), "utf8");
    const kept = /^FORM_ASK_KEPT = timedelta\(days=(\d+)\)$/m.exec(forms);
    expect(kept, "FORM_ASK_KEPT = timedelta(days=<n>) in apps/studio/src/studio/forms.py").not.toBeNull();
    expect(FORM_ASK_REUSED_MS * 2).toBeLessThanOrEqual(Number(kept?.[1]) * 24 * HOUR);
  });
});
