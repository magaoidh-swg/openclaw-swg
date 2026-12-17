import { describe, expect, it } from "vitest";
import {
  createGm,
  evalConsoleLine,
  GmRefusal,
  isReadOnlySql,
  luaString,
  moduleUndefined,
  numberLines,
  parseEvalMode,
  parseJournal,
  protectArg,
  resolveReadPath,
  undoTarget,
  type GmDeps,
  type JournalEntry,
} from "./gm.js";
import type { ExecResult } from "../../packages/docker-engine/docker.js";
import { asPerson, NeedsApproval } from "../../packages/core/approvals.js";

describe("resolveReadPath", () => {
  it("maps the four roots and refuses everything else", () => {
    expect(resolveReadPath("scripts/screenplays/a.lua", "/core3/bin", "/core3/docs")).toBe("/core3/bin/scripts/screenplays/a.lua");
    expect(resolveReadPath("doc/lua-api/index.md", "/core3/bin", "/core3/docs")).toBe("/core3/bin/doc/lua-api/index.md");
    expect(resolveReadPath("conf/config.lua", "/core3/bin", "/core3/docs")).toBe("/core3/bin/conf/config.lua");
    expect(resolveReadPath("docs/systems/x.md", "/core3/bin", "/core3/docs")).toBe("/core3/docs/systems/x.md");
    expect(resolveReadPath("./docs", "/core3/bin", "/core3/docs")).toBe("/core3/docs");
    for (const bad of ["/etc/passwd", "scripts/../conf/x", "databases/x.db", "conf/config-local.lua", "conf/rest/token", "x/a.pem", ".env", ""]) {
      expect(() => resolveReadPath(bad, "/core3/bin", "/core3/docs"), bad).toThrow(GmRefusal);
    }
  });
});

describe("numberLines", () => {
  it("numbers a window and says how to read on", () => {
    expect(numberLines("a\nb\nc\n", 1, 2)).toBe("1\ta\n2\tb\n… 1 more line(s); read again with from_line=3");
    expect(numberLines("a\nb\nc\n", 3, 10)).toBe("3\tc");
    expect(numberLines("a\n", 5, 10)).toBe("(the file has 1 line(s))");
  });
});

describe("isReadOnlySql", () => {
  it("allows one read statement only", () => {
    expect(isReadOnlySql("SELECT * FROM characters;")).toBe(true);
    expect(isReadOnlySql("show tables")).toBe(true);
    expect(isReadOnlySql("SELECT 'update me' AS x")).toBe(true);
    expect(isReadOnlySql("UPDATE accounts SET admin_level=15")).toBe(false);
    expect(isReadOnlySql("SELECT 1; DROP TABLE accounts")).toBe(false);
    expect(isReadOnlySql("SELECT * INTO OUTFILE '/tmp/x' FROM accounts")).toBe(false);
    expect(isReadOnlySql("WITH x AS (SELECT 1) DELETE FROM accounts")).toBe(false);
  });
});

describe("eval helpers", () => {
  it("builds the console line", () => {
    expect(evalConsoleLine("e1", "change", {})).toBe("runLuaFunction GameMaster:eval:e1");
    expect(evalConsoleLine("e1", "read", { protect: "protect=A,B" })).toBe("runLuaFunction GameMaster:eval:e1:mode=read:protect=A,B");
    expect(evalConsoleLine("e1", "destructive", { allowProtected: true, instructionBudget: 5.5 })).toBe(
      "runLuaFunction GameMaster:eval:e1:dangerous=1:destructive=1:allow_protected=1:instruction_budget=5",
    );
  });
  it("parses modes and protect lists, and quotes Lua strings", () => {
    expect(parseEvalMode(undefined)).toBe("change");
    expect(parseEvalMode("read")).toBe("read");
    expect(() => parseEvalMode("root")).toThrow(GmRefusal);
    expect(protectArg(["Ann", " bad:name", "O'Neil"])).toBe("protect=Ann,O'Neil");
    expect(protectArg([])).toBeUndefined();
    expect(luaString('a"b\\c\nd')).toBe('"a\\"b\\\\c\\nd"');
  });
  it("picks the newest change that has not been undone", () => {
    const j: JournalEntry[] = parseJournal(
      [
        JSON.stringify({ t: "1", kind: "eval", id: "a", ok: true, undo: "x" }),
        "{torn",
        JSON.stringify({ t: "2", kind: "eval", id: "b", ok: true, undo: "y" }),
        JSON.stringify({ t: "3", kind: "undo", id: "c", undoes: "b", ok: true }),
        JSON.stringify({ t: "4", kind: "eval", id: "d", ok: false, undo: "z" }),
      ].join("\n"),
    );
    expect(j).toHaveLength(4);
    expect(undoTarget(j)?.id).toBe("a");
    expect(undoTarget(j, "b")).toBeUndefined();
  });
});

function fakeDeps(over: Partial<GmDeps> = {}) {
  const files = new Map<string, string>();
  const calls: string[][] = [];
  const lines: string[] = [];
  const backups: string[] = [];
  const ok = (stdout = ""): ExecResult => ({ code: 0, stdout, stderr: "" }) as ExecResult;
  const deps: GmDeps = {
    coreDir: "/core3/bin",
    docsDir: "/core3/docs",
    evalDir: "/tmp/gm-eval",
    agentScriptsDir: () => "/agent",
    protectedCharacters: ["Owner"],
    luaCheck: "luac5.3",
    luaInterpreter: "lua5.3",
    now: () => 1000,
    iso: () => "T",
    random: () => 0.5,
    exec: async (cmd, opts) => {
      calls.push(cmd);
      if (cmd[0] === "sh" && cmd[2]?.includes("cat > \"$2\"")) files.set(cmd[5]!, opts?.input ?? "");
      else if (cmd[0] === "sh" && cmd[2]?.includes("cat >> ")) files.set(cmd[4]!, (files.get(cmd[4]!) ?? "") + (opts?.input ?? ""));
      else if (cmd[0] === "cat") {
        const f = files.get(cmd[1]!);
        if (f === undefined) return { code: 1, stdout: "", stderr: "no such file" } as ExecResult;
        return ok(f);
      }
      return ok();
    },
    consoleLine: async (line) => {
      lines.push(line);
      const id = line.split(":")[2]!;
      files.set(`/tmp/gm-eval/${id}.json`, JSON.stringify({ ok: true, results: [1] }));
      return [];
    },
    backup: async (label) => {
      backups.push(label);
      return `backup /backups/${label}\nmore`;
    },
    sql: async (q) => `rows for ${q}`,
    ...over,
  };
  return { deps, files, calls, lines, backups };
}

describe("createGm", () => {
  it("runs a read eval without journalling, passing the protected list", async () => {
    const f = fakeDeps();
    const out = await createGm(f.deps).eval({ code: "return 1", mode: "read" });
    expect(out).toContain("(read)");
    expect(out).toContain('"ok": true');
    expect(f.lines[0]).toMatch(/^runLuaFunction GameMaster:eval:e\w+:mode=read:protect=Owner$/);
    expect(f.files.has("/agent/journal/journal.jsonl")).toBe(false);
  });

  it("refuses a change without undo, and a dangerous or protected eval waits for a person before anything is sent", async () => {
    const f = fakeDeps();
    const gm = createGm(f.deps);
    await expect(gm.eval({ code: "x()" })).rejects.toThrow(/needs `undo`/);
    await expect(gm.eval({ code: "x()", mode: "dangerous" })).rejects.toThrow(NeedsApproval);
    await expect(gm.eval({ code: "x()", undo: "y()", allow_protected: true })).rejects.toThrow(NeedsApproval);
    expect(f.lines).toEqual([]);
    expect(f.backups).toEqual([]);
  });

  it("journals a change and undoes it once", async () => {
    const f = fakeDeps();
    const gm = createGm(f.deps);
    await gm.eval({ code: "x()", undo: "y()" });
    const undo = await gm.undo(undefined);
    expect(undo).toMatch(/^undo of e/);
    expect(await gm.undo(undefined)).toMatch(/nothing to undo/);
    const journal = parseJournal(f.files.get("/agent/journal/journal.jsonl")!);
    expect(journal.map((e) => e.kind)).toEqual(["eval", "undo"]);
    expect(await gm.history(10)).toContain("undo");
  });

  it("backs up before a dangerous eval", async () => {
    const f = fakeDeps();
    const out = await asPerson("operator", () => createGm(f.deps).eval({ code: "x()", mode: "destructive" }));
    expect(f.backups).toEqual(["pre-eval-destructive"]);
    expect(out).toMatch(/^backup first: backup \/backups\/pre-eval-destructive\n/);
    expect(f.lines[0]).toContain(":dangerous=1:destructive=1");
  });

  it("explains a missing result file", async () => {
    const f = fakeDeps({ consoleLine: async () => [] });
    await expect(createGm(f.deps).eval({ code: "return 1", mode: "read" })).rejects.toThrow(/no result for eval/);
  });

  it("guards SQL writes", async () => {
    const f = fakeDeps();
    const gm = createGm(f.deps);
    expect(await gm.sql("SELECT 1", undefined, undefined)).toBe("rows for SELECT 1");
    await expect(gm.sql("DELETE FROM x", undefined)).rejects.toThrow(/read-only by default/);
    await expect(gm.sql("DELETE FROM x", true)).rejects.toThrow(NeedsApproval);
    expect(f.backups).toEqual([]);
    expect(await asPerson("operator", () => gm.sql("DELETE FROM x", true))).toBe("backup first: backup /backups/pre-sql-write\nrows for DELETE FROM x");
    expect(f.files.get("/agent/journal/journal.jsonl")).toContain('"kind":"sql"');
  });

  it("checks overrides before installing them", async () => {
    const bad = fakeDeps({
      exec: async (cmd) => ({ code: cmd[0] === "lua5.3" ? 1 : 0, stdout: "", stderr: "attempt to index a nil value" }) as ExecResult,
    });
    const gm = createGm(bad.deps);
    await expect(asPerson("operator", () => gm.override("put", "config/config-gm.lua", "Core3.X.y = 1"))).rejects.toThrow(/empty Core3 table/);
    await expect(gm.override("put", "managers/loot_manager.lua", "x = 1")).rejects.toThrow(NeedsApproval);
    await expect(asPerson("operator", () => gm.override("put", "../etc/x.lua", "x = 1"))).rejects.toThrow(/path must be/);
    const f = fakeDeps();
    expect(await asPerson("operator", () => createGm(f.deps).override("put", "managers/loot_manager.lua", "yellowChance = 1"))).toMatch(/^installed managers\/loot_manager\.lua/);
    expect(f.calls.some((c) => c[0] === "luac5.3" && c[1] === "-p")).toBe(true);
  });

  it("tells through GameMaster:_tell with a quoted string", async () => {
    const f = fakeDeps();
    await createGm(f.deps).tell("Ann", 'say "hi"');
    const src = [...f.files.entries()].find(([k]) => k.endsWith(".lua"))?.[1];
    expect(src).toBe('return GameMaster:_tell({name = "Ann", text = "say \\"hi\\""})');
    await expect(createGm(f.deps).tell("a b", "x")).rejects.toThrow(GmRefusal);
  });
});

describe("the module's name: GameMaster, and the older global on a server built before it", () => {
  // A made-up server that knows the module by one name only. Any other name is "not defined", as
  // ServerCore's runLuaFunction says it.
  function serverKnowing(name: string) {
    const f = fakeDeps();
    f.deps.consoleLine = async (line) => {
      f.lines.push(line);
      const [module, , id] = line.replace("runLuaFunction ", "").split(":");
      if (module !== name) return [`Attemping to run ${module}:eval`, `Failed to runLuaFunction ${module}:eval: not defined`];
      f.files.set(`/tmp/gm-eval/${id}.json`, JSON.stringify({ ok: true, results: [1] }));
      return [`{"id":"${id}"}`];
    };
    return f;
  }
  const modules = (lines: string[]) => lines.map((l) => l.split(" ")[1]!.split(":")[0]);

  it("calls GameMaster, and never the older name, on a server that has it", async () => {
    const f = serverKnowing("GameMaster");
    const gm = createGm(f.deps);
    expect(await gm.eval({ code: "return 1", mode: "read" })).toContain('"ok": true');
    await gm.tell("Ann", "hi");
    expect(modules(f.lines)).toEqual(["GameMaster", "GameMaster"]);
    const src = [...f.files.entries()].find(([k]) => k.endsWith(".lua"))?.[1];
    expect(src).toBe('return GameMaster:_tell({name = "Ann", text = "hi"})');
  });

  it("falls back to DungeonMaster once when GameMaster is not defined, and remembers it", async () => {
    const f = serverKnowing("DungeonMaster");
    const gm = createGm(f.deps);
    expect(await gm.eval({ code: "return 1", mode: "read" })).toContain('"ok": true');
    await gm.eval({ code: "return 2", mode: "read" });
    expect(modules(f.lines)).toEqual(["GameMaster", "DungeonMaster", "DungeonMaster"]);
  });

  it("writes a tell's snippet again for the older name when the first call finds GameMaster missing", async () => {
    const f = serverKnowing("DungeonMaster");
    await createGm(f.deps).tell("Ann", "hi");
    expect(modules(f.lines)).toEqual(["GameMaster", "DungeonMaster"]);
    const src = [...f.files.entries()].find(([k]) => k.endsWith(".lua"))?.[1];
    expect(src).toBe('return DungeonMaster:_tell({name = "Ann", text = "hi"})');
  });

  it("does not fall back on any other failure", async () => {
    const f = fakeDeps();
    f.deps.consoleLine = async (line) => {
      f.lines.push(line);
      return ["Failed to runLuaFunction GameMaster:eval: attempt to index a nil value"];
    };
    await expect(createGm(f.deps).eval({ code: "return 1", mode: "read" })).rejects.toThrow(/Is GameMaster:eval loaded/);
    expect(modules(f.lines)).toEqual(["GameMaster"]);
    expect(moduleUndefined(["Failed to runLuaFunction GameMaster:eval: not defined"], "GameMaster")).toBe(true);
    expect(moduleUndefined(["Failed to runLuaFunction DungeonMaster:eval: not defined"], "GameMaster")).toBe(false);
  });
});
