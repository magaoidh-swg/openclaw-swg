// The skills for agents who work on this repository (.agents/skills/, with pointers in .claude/skills/),
// AGENTS.md and the knowledge base name files of this repository. This holds them to what exists:
// a skill has front matter a harness can read, its pointer says the same, AGENTS.md lists it, and a
// path written in backticks is a file or a folder that is there. Relative links are checked for every
// page by docs.test.ts.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SKILLS = ".agents/skills";
const POINTERS = ".claude/skills";

const folders = (dir: string) => readdirSync(dir).filter((name) => statSync(`${dir}/${name}`).isDirectory()).sort();
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

/** The front matter of a skill file: its fields, and the text after it. */
function frontMatter(file: string): { fields: Record<string, string>; body: string } | undefined {
  const text = read(file);
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!front) return undefined;
  const fields: Record<string, string> = {};
  for (const line of (front[1] ?? "").split("\n")) {
    const field = /^([a-z-]+): (.*)$/.exec(line);
    if (field) fields[field[1] ?? ""] = (field[2] ?? "").trim();
  }
  return { fields, body: text.slice(front[0].length) };
}

const skills = folders(SKILLS);

describe("skills for agents who work on this repository", () => {
  it("there are some, and each is a folder with a SKILL.md", () => {
    expect(skills.length).toBeGreaterThan(5);
    for (const name of skills) expect(existsSync(`${SKILLS}/${name}/SKILL.md`), name).toBe(true);
  });

  it("each has front matter: its folder's name, and a description that says when to use it", () => {
    const problems: string[] = [];
    for (const name of skills) {
      const skill = frontMatter(`${SKILLS}/${name}/SKILL.md`);
      if (!skill) {
        problems.push(`${name}: no front matter`);
        continue;
      }
      if (skill.fields.name !== name) problems.push(`${name}: name is "${skill.fields.name}"`);
      const description = skill.fields.description ?? "";
      if (description.length < 60) problems.push(`${name}: the description is missing or too short`);
      else if (!/\bUse (when|for|at|before)\b/.test(description)) problems.push(`${name}: the description does not say when to use it ("Use when …")`);
      if (skill.body.trim().length < 200) problems.push(`${name}: no body`);
    }
    expect(problems).toEqual([]);
  });

  it("each has a pointer in .claude/skills/ with the same name and description, and there is no pointer to nothing", () => {
    expect(folders(POINTERS)).toEqual(skills);
    for (const name of skills) {
      const real = frontMatter(`${SKILLS}/${name}/SKILL.md`);
      const pointer = frontMatter(`${POINTERS}/${name}/SKILL.md`);
      expect(pointer?.fields, name).toEqual(real?.fields);
      expect(pointer?.body, name).toContain(`${SKILLS}/${name}/SKILL.md`);
    }
  });

  it("AGENTS.md lists every one of them, and CLAUDE.md points at AGENTS.md", () => {
    const agents = read("AGENTS.md");
    for (const name of skills) expect(agents, name).toContain(`(${SKILLS}/${name}/SKILL.md)`);
    expect(agents).toContain("## 5. When you learn something");
    const claude = read("CLAUDE.md");
    expect(claude).toContain("(AGENTS.md)");
    expect(claude.trim().split("\n").length).toBeLessThanOrEqual(3);
  });

  it("the knowledge base's index names every finding, and every finding has the three parts", () => {
    const index = read("docs/knowledge/README.md");
    const findings = readdirSync("docs/knowledge").filter((f) => f.endsWith(".md") && f !== "README.md");
    expect(findings.length).toBeGreaterThan(5);
    for (const file of findings) {
      expect(index, file).toContain(`(${file})`);
      const text = read(`docs/knowledge/${file}`);
      for (const part of ["**The fact.**", "**How it was found.**", "**What it means for us.**"]) expect(text, `${file}: ${part}`).toContain(part);
    }
  });
});

describe("paths written in backticks", () => {
  // What a path of this repository starts with. `script/…` and `src:…` are the game's, in other repositories.
  const ROOTS = [".agents", ".claude", ".github", "apps", "deploy", "docs", "drivers", "packages", "plugins", "prompts", "scripts", "site", "skills", "tests"];
  const looksLikeOurs = new RegExp(`^(?:${ROOTS.map((r) => r.replace(".", "\\.")).join("|")})/[A-Za-z0-9_./-]*$`);
  const pages = [
    "AGENTS.md",
    ...skills.map((name) => `${SKILLS}/${name}/SKILL.md`),
    ...readdirSync("docs/knowledge").filter((f) => f.endsWith(".md")).map((f) => `docs/knowledge/${f}`),
  ];

  it("name a file or a folder that exists", () => {
    const missing: string[] = [];
    let checked = 0;
    for (const page of pages) {
      // not the fenced blocks: a command there may name a file it creates
      const prose = read(page).replace(/```[\s\S]*?```/g, "");
      for (const m of prose.matchAll(/`([^`\n]+)`/g)) {
        const path = (m[1] ?? "").replace(/[.,;:]+$/, "");
        if (!looksLikeOurs.test(path)) continue;
        checked += 1;
        if (!existsSync(path.replace(/\/$/, ""))) missing.push(`${page}: ${path}`);
      }
    }
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(100);
  });
});
