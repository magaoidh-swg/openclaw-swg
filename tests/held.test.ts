// What the Approvals page lists as "waits for a person" is declared (packages/core/held.ts, and one table beside
// each driver's reasons), because a reason is a sentence written where a call is checked. This reads the sources so
// that the declared lists cannot drift from the code: every reason in code has an entry of its kind, and every entry
// has a reason behind it (#428).
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { HELD as CORE3_HELD, UNASKED as CORE3_UNASKED } from "../drivers/core3/held.ts";
import { changesSomething as core3Changes } from "../drivers/core3/roles.ts";
import { changesSomething as swgSourceChanges } from "../drivers/swg-source/changes.ts";
import { HELD as SWG_SOURCE_HELD, UNASKED as SWG_SOURCE_UNASKED } from "../drivers/swg-source/held.ts";
import { CORE_HELD, HELD_KINDS, PROTECTED_WAITS, waitsView, type Held, type HeldKind } from "../packages/core/held.ts";

interface Site {
  file: string;
  line: number;
  kind: HeldKind;
  /** The reason as it is written: the source of the call's argument. */
  text: string;
}

/** The files of a folder that are the product's own code: no test, no fixture, nothing generated. */
const sources = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((f) => `${folder}/${f.replace(/\\/g, "/")}`)
    .filter((f) => f.endsWith(".ts") && !/\.(test|fixture|generated)\.ts$/.test(f) && !f.includes("/scenarios/"));

/**
 * Every place a file says "this waits": `needsPerson(…)` and `needsAPerson(…)` are held, `needsApproval(…)` risky, and a
 * `new NeedsApproval(…)` thrown by a rule of its own waits under a setting. In budget.ts the reasons are the sentences
 * `overBudget` and `aboveTable` collect (`out.push`), which gifts.ts hands to `needsPerson` joined.
 */
function sitesIn(file: string): Site[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const out: Site[] = [];
  const add = (node: ts.CallExpression | ts.NewExpression, kind: HeldKind, arg = node.arguments?.[0]) => {
    if (arg) out.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, kind, text: arg.getText(source) });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      if (callee === "needsPerson" || callee === "needsAPerson") add(node, "held");
      else if (callee === "needsApproval") add(node, "risky");
      else if (callee === "out.push" && file.endsWith("/budget.ts")) {
        const arg = node.arguments[0];
        if (arg && ts.isObjectLiteralExpression(arg)) {
          const text = arg.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === "text");
          if (text && ts.isPropertyAssignment(text)) add(node, "held", text.initializer);
        } else add(node, "held");
      }
    } else if (ts.isNewExpression(node) && node.expression.getText(source) === "NeedsApproval") add(node, "setting");
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/**
 * A reason that is handed on, not written: the argument is a name. Each is listed with where its words are written,
 * and that place is read instead.
 */
const HANDED_ON: Record<string, readonly string[]> = {
  // the sentences of budget.ts (aboveTable, overBudget), read above as `out.push`
  "packages/core/gifts.ts": ['reasons.join("; ")'],
};
/** The definitions themselves throw what they were given. */
const DEFINITIONS = "packages/core/approvals.ts";

const written = (site: Site) => site.file !== DEFINITIONS && !HANDED_ON[site.file]?.includes(site.text);

const covered = (site: Site, held: readonly Held[]) => held.some((h) => h.kind === site.kind && h.says.some((s) => site.text.includes(s)));

const SCOPES: Array<{ name: string; folder: string; held: readonly Held[]; own: readonly Held[] }> = [
  { name: "the service's own", folder: "packages", held: CORE_HELD, own: CORE_HELD },
  { name: "the swg-source driver's", folder: "drivers/swg-source", held: [...CORE_HELD, ...SWG_SOURCE_HELD], own: SWG_SOURCE_HELD },
  { name: "the core3 driver's", folder: "drivers/core3", held: [...CORE_HELD, ...CORE3_HELD], own: CORE3_HELD },
];

describe("what waits for a person is declared for every reason in code (#428)", () => {
  const sites = new Map(SCOPES.map((scope) => [scope.name, sources(scope.folder).flatMap(sitesIn).filter(written)]));
  const everySite = [...sites.values()].flat();

  it("finds the reasons: the reader above still matches how the code says it", () => {
    expect(sites.get("the service's own")?.length).toBeGreaterThanOrEqual(6);
    expect(sites.get("the swg-source driver's")?.length).toBeGreaterThanOrEqual(15);
    expect(sites.get("the core3 driver's")?.length).toBeGreaterThanOrEqual(6);
    // what is handed on is still there to be handed on
    for (const [file, texts] of Object.entries(HANDED_ON)) for (const text of texts) expect(sitesIn(file).map((s) => s.text), file).toContain(text);
  });

  for (const scope of SCOPES) {
    it(`${scope.name} reasons each have an entry of their kind`, () => {
      const missing = (sites.get(scope.name) ?? []).filter((site) => !covered(site, scope.held)).map((site) => `${site.file}:${site.line} (${site.kind}) ${site.text.slice(0, 120)}`);
      // a reason listed here is new: add its entry to the table beside it, with a piece of its words in `says`
      expect(missing).toEqual([]);
    });

    it(`${scope.name} entries each have a reason behind them`, () => {
      // what every driver holds may be written in a driver; a driver's own entry is written in its folder
      const found = scope.own === CORE_HELD ? everySite : (sites.get(scope.name) ?? []);
      const texts = sources(scope.folder).map((f) => readFileSync(f, "utf8"));
      const stale: string[] = [];
      for (const h of scope.own) {
        for (const says of h.says) {
          // the plan of a ticket is asked for with `approvals.ask`, and its words are a sentence of tickets.ts
          const there = found.some((site) => site.kind === h.kind && site.text.includes(says)) || (h.tools.includes("ticket") && texts.some((text) => text.includes(says)));
          if (!there) stale.push(`${h.what}: "${says}"`);
        }
      }
      expect(stale).toEqual([]);
    });
  }

  it("what both drivers hold is found in both", () => {
    for (const says of ["above the cap of", "is a bulk grant", "is a protected character"]) {
      for (const scope of ["the swg-source driver's", "the core3 driver's"]) expect((sites.get(scope) ?? []).some((site) => site.kind === "held" && site.text.includes(says)), `${scope} "${says}"`).toBe(true);
    }
  });
});

/** A driver's tools by name, from the document its descriptions are written to (tool-docs.test.ts keeps it so). */
const toolsOf = (driver: string): string[] => [...readFileSync(`docs/tools/${driver}.md`, "utf8").matchAll(/^## ([a-z_0-9]+)$/gm)].map((m) => m[1] as string);

describe("the lists a server shows (#428)", () => {
  const numbers = { creditsCap: 10_000, bulkCount: 5, characterDay: 100_000, agentDay: 300_000, arc: 500_000 };

  it("names this server's numbers, lists an action once, and puts what is held first", () => {
    const view = waitsView([...CORE_HELD, ...SWG_SOURCE_HELD], SWG_SOURCE_UNASKED, { tools: toolsOf("swg-source"), numbers, changes: swgSourceChanges });
    expect(view.waits.map((w) => w.what).join("\n")).not.toMatch(/[{}]/);
    expect(view.waits).toContainEqual({ what: "A grant of more than 10,000 credits at once", kind: "held" });
    expect(view.waits).toContainEqual({ what: "A gift that takes one arc past 500,000 credits' worth in all", kind: "held" });
    expect(view.waits.filter((w) => w.what === PROTECTED_WAITS)).toEqual([{ what: PROTECTED_WAITS, kind: "held" }]);
    // every entry of both tables is there, once: each names a tool this driver has
    expect(view.waits).toHaveLength(new Set([...CORE_HELD, ...SWG_SOURCE_HELD].map((h) => h.what)).size);
    const order = view.waits.map((w) => HELD_KINDS.indexOf(w.kind));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // a read waits under no policy; a tell, a waypoint and a small reward are changes that run
    expect(view.runs).toEqual([
      { what: "Reading a character: where they are, their level, credits and quests", reads: true },
      { what: "Reading the lore", reads: true },
      { what: "A tell to a player", reads: false },
      { what: "A waypoint in a player's datapad", reads: false },
      { what: "A reward inside the reward table for the character's level and inside every budget", reads: false },
    ]);
  });

  it("lists only what this server's tools can raise", () => {
    const tools = toolsOf("core3");
    const view = waitsView([...CORE_HELD, ...CORE3_HELD], CORE3_UNASKED, { tools, numbers, changes: core3Changes });
    const whats = view.waits.map((w) => w.what);
    expect(whats.join("\n")).not.toMatch(/[{}]|\barc\b/);
    expect(whats).toContain("A write to the game's database");
    expect(whats).toContain("A lasting change to the server's rules, applied at its next restart");
    expect(view.runs.map((r) => r.reads)).toEqual([true, false, false]);
    // every tool this driver's tables name is one it has, or the entry would never show
    for (const h of CORE3_HELD) for (const tool of h.tools) expect(tools, tool).toContain(tool);
    for (const u of CORE3_UNASKED) expect(tools, u.tool).toContain(u.tool);
    // with no tool at all: only what every server holds
    expect(waitsView(CORE_HELD, [], { tools: [], numbers, changes: () => true }).waits.map((w) => w.what)).toEqual([
      PROTECTED_WAITS,
      'Every change, for an agent set to "every change waits"',
      "A Developer key's change that names no character, while the ruleset lets it change test characters only",
    ]);
  });

  it("lists no cap and no budget while the ruleset holds none (the switch caps is off), and everything else as before", () => {
    const server = { tools: ["grant", "arc", "story"], numbers, changes: () => true };
    const held = waitsView(CORE_HELD, [], server).waits.map((w) => w.what);
    const off = waitsView(CORE_HELD, [], { ...server, capped: false }).waits.map((w) => w.what);
    expect(held.filter((w) => !off.includes(w))).toEqual(CORE_HELD.filter((h) => h.caps).map((h) => h.what.replace(/\{([A-Za-z]+)\}/g, (_, n: string) => (numbers as Record<string, number>)[n]!.toLocaleString("en-US"))));
    expect(CORE_HELD.filter((h) => h.caps)).toHaveLength(7);
    expect(off).toContain(PROTECTED_WAITS);
    expect(off).toContain("Your own grant to a character who is not on the test list, while the ruleset holds a grant by hand");
  });
});
