// The audit report's words for how the web application is reached (#417): the Audit tab's line (the menu's title and
// "The pages" on What the words mean) and the Tools page's refusal of the tool audit. Neither says "password" where
// there is none.
import { describe, expect, it } from "vitest";
import { aboutFor, auditAbout, RECORDS } from "../../apps/web/src/lib/nav.ts";
import { auditBlocked } from "./again.ts";
import { OPERATOR_BLOCKED } from "../../drivers/swg-source/roles.ts";

const audit = RECORDS.find((t) => t.to === "/audit")!;
const there = () => true;

describe("the audit report's words for each access (#417)", () => {
  it("the Audit tab: asked behind a password, shown when declared private, never shown when open", () => {
    expect(aboutFor(audit, there, true, "password")).toMatch(/^For the owner alone, behind the password every time: what was given/);
    expect(aboutFor(audit, there, true, "private")).toMatch(/^For the owner alone, shown here because this web application is declared private: what was given/);
    expect(aboutFor(audit, there, true, "open")).toMatch(/^For the owner alone, and never shown here: this web application has no password, so the owner reads it with the Developer key/);
    for (const a of ["private", "open"] as const) expect(auditAbout(a)).not.toMatch(/behind the password|password is given/);
    // before the service has said how it is reached, the line names no state
    expect(aboutFor(audit, there, true, undefined)).toBe(audit.about);
    expect(audit.about).not.toMatch(/password/);
  });

  it("the Tools page's refusal of the tool audit says what this web application does", () => {
    expect(auditBlocked("password")).toMatch(/the Audit page shows it after the password is given again$/);
    expect(auditBlocked("private")).toMatch(/the Audit page shows it, because this web application is declared private$/);
    expect(auditBlocked("open")).toMatch(/never shows it: the owner reads it with the Developer key \(the tool audit\)$/);
    for (const a of ["private", "open"] as const) expect(auditBlocked(a)).not.toMatch(/password is given/);
    // the table's own sentence, for a page that does not know the access, names no state either
    expect(OPERATOR_BLOCKED.audit).not.toMatch(/password/);
  });
});
