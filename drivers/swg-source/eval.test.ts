import { describe, expect, it } from "vitest";
import {
  BODY_FIRST_LINE,
  checkDataTablePaths,
  checkEvalCode,
  compileErrors,
  evalArgs,
  evalClassName,
  evalSource,
  mapLines,
  namedProtected,
  stripJava,
  unescapeReply,
} from "./eval.ts";

describe("eval template", () => {
  it("puts the body at BODY_FIRST_LINE inside run(obj_id self, dictionary args)", () => {
    const src = evalSource("e_abc1", 'String s = "hi";\r\nreturn s;\n\n');
    const lines = src.split("\n");
    expect(lines[0]).toBe("package script.gm.eval;");
    expect(lines).toContain("public class e_abc1 extends script.base_script");
    expect(lines).toContain("    public e_abc1()");
    expect(lines[BODY_FIRST_LINE - 2]).toBe("    {");
    expect(lines[BODY_FIRST_LINE - 3]).toBe("    public static String run(obj_id self, dictionary args) throws Exception");
    expect(lines[BODY_FIRST_LINE - 1]).toBe('String s = "hi";');
    expect(lines[BODY_FIRST_LINE]).toBe("return s;");
    expect(src.endsWith("    }\n}\n")).toBe(true);
  });

  it("class names follow the bridge's rule", () => {
    expect(evalClassName("amj3k2l0abcd1")).toBe("e_amj3k2l0abcd1");
    expect(evalClassName("a-b")).toBe("e_a_b");
    expect(() => evalClassName("x".repeat(41))).toThrow(/cannot make/);
  });
});

describe("eval checks", () => {
  it("strips strings, chars, comments and text blocks", () => {
    expect(stripJava('a("setObjVar(") // destroyObject(\n/* grant( */ b(\'(\') """\nkill(\n"""')).toBe('a("")  \n  b(\'\') ""');
  });

  it("refuses code that names handback in any way, in every mode: the operator's acts are never an eval's (#566)", () => {
    const tries = [
      'messageTo(getPlayerCreatureById(1), "gmHandbackClean", new dictionary(), 1, false); return "";',
      'System.setProperty("gm.bridge.handback", "x.1"); return "";',
      "script.gm.gm_bridge.handback(\"id=1&action=clean\"); return \"\";",
      '// handback\nreturn "";',
      'utils.removeScriptVar(self, "gm.HANDBACK_JOB"); return "";',
      'System.setProperty("gm.bridge.process", "x"); return "";',
    ];
    for (const code of tries) for (const mode of ["read", "change", "dangerous", "destructive"] as const) {
      expect(() => checkEvalCode(code, mode), `${mode}: ${code}`).toThrow("code names handback: cleaning what the bridge left, and handback mode, are the operator's (the Setup page), never an eval's, in any mode");
    }
    expect(() => checkEvalCode('return "handBack";', "read", "undo")).toThrow(/^undo names handback/);
    expect(() => checkEvalCode('return "back at hand";', "read")).not.toThrow();
  });

  it("refuses a datatable call next to a file that is not a datatable, in every mode", () => {
    // the eval that stopped a game server: a string table opened as a datatable, through an array
    const crashed = [
      'String[] paths = new String[] { "misc/quest_crc_string_table.iff", "datatables/quest/groundquests.iff" };',
      "for (int i = 0; i < paths.length; i++) dataTableOpen(paths[i]);",
      'return "";',
    ].join("\n");
    for (const mode of ["read", "change", "dangerous", "destructive"] as const) {
      expect(() => checkEvalCode(crashed, mode)).toThrow(/misc\/quest_crc_string_table\.iff.*stops the game server/);
    }
    expect(() => checkEvalCode('return "" + dataTableGetNumRows("datatables/player/quests.iff");', "read")).not.toThrow();
    // a template path is fine where no datatable is opened
    expect(() => checkEvalCode('return getTemplateName(self) + "object/tangible/x.iff";', "read")).not.toThrow();
    expect(() => checkDataTablePaths('dataTableOpen("abstract/x.iff"); return "";', "undo")).toThrow(/^undo calls dataTable/);
  });

  it("read mode refuses writes, other modes refuse danger and destruction", () => {
    expect(() => checkEvalCode('return getName(self);', "read")).not.toThrow();
    expect(() => checkEvalCode('utils.setScriptVar(self, "a", 1); return "";', "read")).toThrow(/refuses setScriptVar\(/);
    expect(() => checkEvalCode('buff.applyBuff(self, "x"); return "";', "read")).toThrow(/refuses applyBuff\(/);
    expect(() => checkEvalCode('List<String> l = new ArrayList<>(); l.add("x"); return l.toString();', "read")).not.toThrow();
    expect(() => checkEvalCode('java.io.File f = null; return "";', "change")).toThrow(/uses java.io/);
    expect(() => checkEvalCode('java.io.File f = null; return "";', "dangerous")).not.toThrow();
    expect(() => checkEvalCode('destroyObject(o); return "";', "dangerous")).toThrow(/mode=destructive/);
    expect(() => checkEvalCode('destroyObject(o); return "";', "destructive")).not.toThrow();
    // an undo may destroy what its change created
    expect(() => checkEvalCode('destroyObject(o); return "";', "change", "undo")).not.toThrow();
    expect(() => checkEvalCode("int a = 1;", "change", "undo")).toThrow(/undo must return a String/);
  });

  it("args and protected names", () => {
    expect(evalArgs({ a: "1", b_2: 3 })).toEqual({ a: "1", b_2: "3" });
    expect(() => evalArgs({ class: "x" })).toThrow(/not id\/class\/player\/verb/);
    expect(() => evalArgs({ A: "x" })).toThrow(/lower case/);
    expect(() => evalArgs({ a: { b: 1 } })).toThrow(/string or a number/);
    expect(() => evalArgs(["a"])).toThrow(/an object/);
    expect(namedProtected('getPlayerIdFromFirstName("tobin")', ["Tobin", "Kira"])).toEqual(["Tobin"]);
    expect(namedProtected('"tobinson"', ["Tobin"])).toEqual([]);
  });
});

describe("eval output", () => {
  it("maps file lines to body lines in javac output and stack traces", () => {
    const n = BODY_FIRST_LINE + 2;
    expect(mapLines(`/x/y/e_q1.java:${n}: error: ';' expected`, "e_q1")).toBe("body line 3: error: ';' expected");
    expect(mapLines(`at script.gm.eval.e_q1.run(e_q1.java:${BODY_FIRST_LINE})`, "e_q1")).toBe("at script.gm.eval.e_q1.run(body line 1)");
    expect(mapLines("e_q1.java:3: error: x", "e_q1")).toBe("template line 3: error: x");
    expect(compileErrors("Note: Some input files use unchecked operations.\r\n/a/e_q1.java:20: error: x\n\n", "e_q1")).toBe(`body line ${20 - BODY_FIRST_LINE + 1}: error: x`);
    expect(compileErrors("z".repeat(5000), "e_q1")).toMatch(/… \(cut\)$/);
  });

  it("unescapes the sync reply", () => {
    expect(unescapeReply("a\\nb\\\\nc\\r")).toBe("a\nb\\nc\r");
  });
});
