import { describe, expect, it } from "vitest";
import {
  ALLOW_DESTRUCTIVE,
  buildReference,
  destructiveRefusal,
  formatWarnings,
  lintLua,
  scan,
  tokenize,
  type LuaApiReference,
} from "./lint.ts";
import { CLASSES, fn, GLOBALS, INDEX } from "./lint.fixture.ts";

const REF: LuaApiReference = buildReference(GLOBALS, INDEX, CLASSES);

const messages = (src: string, ref: LuaApiReference | undefined = REF) => lintLua(src, ref).warnings.map((w) => `${w.line}: ${w.message}`);

describe("tokenize", () => {
  it("drops line and long comments and keeps line numbers", () => {
    const t = tokenize("a -- b(\n--[[ c(\n d( ]] e\n--[==[ ]] f( ]==] g");
    expect(t.map((x) => `${x.line}:${x.value}`)).toEqual(["1:a", "3:e", "4:g"]);
  });

  it("turns every string form into one token", () => {
    const t = tokenize(`x("a(b", 'c\\'d(', [[e(\nf]], [=[ ]] g( ]=]) y`);
    expect(t.filter((x) => x.kind === "string")).toHaveLength(4);
    expect(t.filter((x) => x.kind === "name").map((x) => `${x.line}:${x.value}`)).toEqual(["1:x", "2:y"]);
  });

  it("reads numbers and multi-character operators", () => {
    expect(tokenize("a = 0x1F + 1.5e-3 .. b ~= c ...").map((x) => x.value)).toEqual([
      "a", "=", "0x1F", "+", "1.5e-3", "..", "b", "~=", "c", "...",
    ]);
  });
});

describe("scan", () => {
  it("tells global calls from method and field calls", () => {
    const { calls } = scan(tokenize("foo(1) obj:bar(2) T.baz(3) a.b.c:d()"));
    expect(calls.map((c) => `${c.kind} ${c.name} ${c.args}`)).toEqual([
      "global foo 1",
      "method bar 1",
      "method baz 1",
      "method d 0",
    ]);
  });

  it("does not count definitions as calls", () => {
    const { calls, defined } = scan(
      tokenize("function A(x) end\nlocal function b(y, z) end\nfunction T:m(w) end\nfunction T.n() end\nc = function(v) end"),
    );
    expect(calls).toEqual([]);
    expect([...defined].sort()).toEqual(["A", "T", "b", "c", "v", "w", "x", "y", "z"]);
  });

  it("collects locals, for variables and global assignments", () => {
    const { defined } = scan(tokenize("local a, b = 1\nlocal c <const> = 2\nfor i = 1, 2 do end\nfor k, v in pairs(t) do end\nG = {}"));
    for (const n of ["a", "b", "c", "i", "k", "v", "G"]) expect(defined.has(n)).toBe(true);
  });

  it("counts top-level arguments through nested calls, tables and indexing", () => {
    const { calls } = scan(tokenize('f(a, g(b, c), {1, 2, x = h(3, 4)}, t[i](5, 6), "s,t")'));
    const f = calls.find((c) => c.name === "f");
    expect(f).toMatchObject({ args: 5, open: false });
    expect(calls.find((c) => c.name === "g")).toMatchObject({ args: 2 });
    expect(calls.find((c) => c.name === "h")).toMatchObject({ args: 2 });
  });

  it("marks a call or ... in the last place as open, a parenthesised one as closed", () => {
    const { calls } = scan(tokenize("f(a, g())\nf2(...)\nf3(a, (g()))\nf4()\nf5 'x'\nf6 {1, 2}"));
    const by = (n: string) => calls.find((c) => c.name === n);
    expect(by("f")).toMatchObject({ args: 2, open: true });
    expect(by("f2")).toMatchObject({ args: 1, open: true });
    expect(by("f3")).toMatchObject({ args: 2, open: false });
    expect(by("f4")).toMatchObject({ args: 0, open: false });
    expect(by("f5")).toMatchObject({ args: 1, open: false });
    expect(by("f6")).toMatchObject({ args: 1, open: false });
  });

  it("ignores keywords before a parenthesis", () => {
    const { calls } = scan(tokenize("if (a) then return (b) elseif not (c) and (d) then end while (e) do end"));
    expect(calls).toEqual([]);
  });
});

describe("buildReference", () => {
  it("maps wrapper classes to both constructor names and merges duplicates", () => {
    expect(REF.constructors.has("CreatureObject")).toBe(true);
    expect(REF.constructors.has("LuaCreatureObject")).toBe(true);
    expect(REF.constructors.has("PobShipObject")).toBe(true);
    expect(REF.globals.get("includeFile")?.counts.sort()).toEqual([1, 2]);
    expect(REF.destructiveMethods).toEqual(new Set(["repairInteriorComponent"]));
    expect(REF.globals.get("AddCommand")?.uncertain).toBe(true);
  });

  it("treats a signature with an unknown count as uncertain", () => {
    expect(buildReference([fn("x", [1, null])]).globals.get("x")?.uncertain).toBe(true);
  });

  it("refuses a globals file that is not an array", () => {
    expect(() => buildReference({})).toThrow(/not an array/);
  });
});

describe("lintLua", () => {
  it("is quiet for a clean module", () => {
    const src = [
      "Clean = {}",
      "local function out(m) print('[Clean] ' .. tostring(m)) end",
      "function Clean:run(name)",
      "  local p = getCreatureObject(name)",
      "  local so = SceneObject(p)",
      "  local inv = so:getSlottedObject('inventory')",
      "  local item = getContainerObjectByTemplate(inv, 'object/x.iff', true)",
      "  for i, v in ipairs({1, 2}) do out(string.format('%d', v)) end",
      "  spawnMobile('tatooine', 'rat', 0, 1, 2, 3, 4, 0)",
      "  Clean:helper(function(cb) cb() end)",
      "end",
    ].join("\n");
    expect(lintLua(src, REF)).toEqual({ warnings: [], destructive: [], allowDestructive: false });
  });

  it("warns once per unknown global, listing its lines", () => {
    expect(messages("a = 1\nnotAThing(1)\nx = notAThing()\nother()")).toEqual([
      "2: notAThing() is not a server global; fine if another screenplay defines it (lines 2, 3)",
      "4: other() is not a server global; fine if another screenplay defines it",
    ]);
  });

  it("ignores names in comments and strings", () => {
    expect(messages('-- nope(1)\nlocal s = "nope(2)"\nlocal l = [[\nnope(3)\n]]\n--[[ nope(4) ]]')).toEqual([]);
  });

  it("warns about argument counts no signature accepts, not about uncertain ones", () => {
    expect(messages("spawnMobile('a', 'b')\nspawnMobile(1,2,3,4,5,6,7,8,9)\ncreateEvent(1, 2)\nAddCommand(1, 2, 3, 4, 5)")).toEqual([
      "1: spawnMobile() takes 8 or 9 arguments; this call passes 2 arguments",
      "3: createEvent() takes 5 or 6 arguments; this call passes 2 arguments",
    ]);
  });

  it("allows an open last argument when some count is reachable", () => {
    expect(messages("createEvent(1, 2, 3, 4, unpack(t))\ngetCreatureObject(a, b, T:f())")).toEqual([
      "2: getCreatureObject() takes 1 argument; this call passes at least 2 arguments",
    ]);
  });

  it("does not check a global the script redefines", () => {
    expect(messages("local function spawnMobile() end\nspawnMobile()")).toEqual([]);
  });

  it("finds destructive globals and methods with their lines", () => {
    const r = lintLua("so:destroyObjectFromDatabase()\ndestroyBuilding(id)\ngiveItem(inv, 'x', -1)\nship:repairInteriorComponent(a, b)\nb.destroyBuilding(x)", REF);
    expect(r.destructive.map((d) => `${d.line} ${d.message}`)).toEqual([
      "1 :destroyObjectFromDatabase()",
      "2 destroyBuilding()",
      "4 :repairInteriorComponent()",
      "5 :destroyBuilding()",
    ]);
    expect(r.warnings.map((w) => `${w.line} ${w.message}`)).toContain(
      "3 giveItem() can delete database rows (the reference says so; usually only to clean up a failed call)",
    );
    expect(r.allowDestructive).toBe(false);
    expect(destructiveRefusal("X.lua", r)).toBe(
      `X.lua: destroys database rows (line 1 :destroyObjectFromDatabase(), line 2 destroyBuilding(), line 4 :repairInteriorComponent(), line 5 :destroyBuilding()), NOT installed. If that is intended, add the line "${ALLOW_DESTRUCTIVE}" to the script and put it again.`,
    );
  });

  it("without a reference: only the two method names, no warnings", () => {
    const r = lintLua("so:destroyObjectFromDatabase()\nb:destroyBuilding()\ndestroyBuilding(id)\nunknownThing(1)", undefined);
    expect(r.warnings).toEqual([]);
    expect(r.destructive.map((d) => d.line)).toEqual([1, 2]);
  });

  it("passes with the allow line, not with the marker inside other text", () => {
    expect(lintLua(`${ALLOW_DESTRUCTIVE}\nso:destroyObjectFromDatabase()`).allowDestructive).toBe(true);
    expect(lintLua(`  --precu:allow-destructive  \r\nx()`).allowDestructive).toBe(true);
    expect(lintLua(`-- swg-dm: allow-destructive\nx()`).allowDestructive).toBe(true);
    expect(lintLua(`x() ${ALLOW_DESTRUCTIVE}`).allowDestructive).toBe(false);
    expect(lintLua(`local s = "${ALLOW_DESTRUCTIVE}"`).allowDestructive).toBe(false);
    expect(destructiveRefusal("X.lua", lintLua(`${ALLOW_DESTRUCTIVE}\nso:destroyObjectFromDatabase()`))).toBeNull();
  });

  it("formats warnings as name:line", () => {
    expect(formatWarnings("W.lua", lintLua("\nnope()", REF))).toEqual([
      "W.lua:2: warning: nope() is not a server global; fine if another screenplay defines it",
    ]);
  });
});
