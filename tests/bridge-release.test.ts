// A release of the GM bridge (bridge/README.md): scripts/bridge-release.mjs cut from a made-up fork, and
// bridge/install.sh run on a made-up stock checkout. Every name is made up; nothing is read from the real forks.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const rel = (await import("../scripts/bridge-release.mjs" as string)) as {
  release: (o: Record<string, string>) => { name: string; bridge: number; protocol: number; dsrcCommit: string; folder: string; archive: string; sha256: string; files: number };
};

const ROOT = "sku.0/sys.server/compiled/game";
const ADDED = [`${ROOT}/script/gm/gm_bridge.java`, `${ROOT}/script/library/gm_bridge_lib.java`];
const PATCHED = [`${ROOT}/script/player/base/base_player.java`, `${ROOT}/datatables/name/reserved.tab`];

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "core.autocrlf=false", ...args]).toString().trim();
const write = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

/** A made-up fork: a stock commit (the base), then the bridge on top. The game's files have Windows line endings. */
function fork() {
  const at = mkdtempSync(join(tmpdir(), "gm-bridge-"));
  const dsrc = join(at, "fork");
  mkdirSync(dsrc);
  git(dsrc, "init", "-q");
  const stock = { [PATCHED[0] as string]: "public class base_player\r\n{\r\n    public int OnLogin(obj_id self)\r\n    {\r\n        return SCRIPT_CONTINUE;\r\n    }\r\n}\r\n", [PATCHED[1] as string]: "name\treason\t\r\ncsr\tname_declined_reserved\t\r\n" };
  for (const [p, t] of Object.entries(stock)) write(dsrc, p, t);
  git(dsrc, "add", "-A");
  git(dsrc, "commit", "-q", "-m", "stock");
  const base = git(dsrc, "rev-parse", "HEAD");
  write(dsrc, ADDED[0] as string, "public class gm_bridge\r\n{\r\n    public static final int PROTOCOL = 2;\r\n    public static final int VERSION = 7;\r\n}\r\n");
  write(dsrc, ADDED[1] as string, "public class gm_bridge_lib\r\n{\r\n}\r\n");
  write(dsrc, PATCHED[0] as string, (stock[PATCHED[0] as string] as string).replace("    {\r\n        return", "    {\r\n        // gm bridge\r\n        attachScript(self, \"gm.gm_bridge_player\");\r\n        return"));
  write(dsrc, PATCHED[1] as string, `${stock[PATCHED[1] as string]}^gm$\tname_declined_reserved\t\r\n`);
  git(dsrc, "add", "-A");
  git(dsrc, "commit", "-q", "-m", "GM bridge 7");
  git(dsrc, "tag", "gm-bridge-7");
  const manifest = join(at, "manifest.json");
  writeFileSync(manifest, JSON.stringify({ dsrc: { repository: "https://example.invalid/dsrc", base, version: ADDED[0], added: ADDED, patched: PATCHED.map((path) => ({ path, why: "test" })) } }));
  // a stock checkout of a server: swg-main/dsrc at the base, no repository of its own
  const main = join(at, "swg-main");
  for (const [p, t] of Object.entries(stock)) write(join(main, "dsrc"), p, t);
  mkdirSync(join(main, "dsrc", ROOT, "script", "gm"), { recursive: true });
  return { at, dsrc, base, manifest, main, stock };
}

const sh = spawnSync("sh", ["-c", "command -v git && command -v tar && command -v cmp"], { encoding: "utf8" });
const posix = process.platform !== "win32" && sh.status === 0;

describe("a release of the GM bridge", () => {
  it("is cut from a commit of the fork: the new files whole, the stock files' edits as a patch, the version from the bridge, checksums", () => {
    const f = fork();
    const r = rel.release({ dsrc: f.dsrc, ref: "gm-bridge-7", out: join(f.at, "out"), manifest: f.manifest });
    expect(r).toMatchObject({ name: "gm-bridge-7", bridge: 7, protocol: 2 });
    expect(r.dsrcCommit).toBe(git(f.dsrc, "rev-parse", "gm-bridge-7"));
    // the new files exactly as the fork has them, Windows line endings and all
    expect(readFileSync(join(r.folder, "files", "dsrc", ADDED[0] as string), "utf8")).toContain("VERSION = 7;\r\n");
    const patch = readFileSync(join(r.folder, "patches", "dsrc.patch"), "utf8");
    expect(patch).toContain('+        attachScript(self, "gm.gm_bridge_player");\r');
    expect(patch).not.toContain("gm_bridge_lib");
    const info = JSON.parse(readFileSync(join(r.folder, "release.json"), "utf8")) as { bridge: number; dsrc: { commit: string; base: string }; files: Array<{ path: string; sha256: string }> };
    expect(info.dsrc).toMatchObject({ commit: r.dsrcCommit, base: f.base });
    for (const file of info.files) expect(createHash("sha256").update(readFileSync(join(r.folder, file.path))).digest("hex")).toBe(file.sha256);
    expect(info.files.map((x) => x.path).sort()).toEqual([...ADDED.map((p) => `files/dsrc/${p}`), "README.md", "install.sh", "patches/dsrc.patch"].sort());
    expect(readFileSync(`${r.archive}.sha256`, "utf8")).toBe(`${createHash("sha256").update(readFileSync(r.archive)).digest("hex")}  gm-bridge-7.tar.gz\n`);
  });

  it("takes a branch that a fresh clone has only as origin/<branch>", () => {
    const f = fork();
    git(f.dsrc, "branch", "bridge-branch");
    const clone = join(f.at, "clone");
    execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", f.dsrc, clone]);
    expect(() => git(clone, "rev-parse", "--verify", "--quiet", "bridge-branch^{commit}")).toThrow();
    const r = rel.release({ dsrc: clone, ref: "bridge-branch", out: join(f.at, "out"), manifest: f.manifest });
    expect(r.dsrcCommit).toBe(git(f.dsrc, "rev-parse", "gm-bridge-7"));
  });

  it("refuses a commit that changed a file of the game the manifest does not name, or a ref that is no commit", () => {
    const f = fork();
    write(f.dsrc, `${ROOT}/script/gm/gm_new_verb.java`, "class gm_new_verb {}\r\n");
    git(f.dsrc, "add", "-A");
    git(f.dsrc, "commit", "-q", "-m", "a new file");
    expect(() => rel.release({ dsrc: f.dsrc, ref: "HEAD", out: join(f.at, "out"), manifest: f.manifest })).toThrow(/the fork changed files the manifest does not name.*gm_new_verb\.java/);
    expect(() => rel.release({ dsrc: f.dsrc, ref: "no-such-tag", out: join(f.at, "out"), manifest: f.manifest })).toThrow(/no-such-tag is not a commit/);
  });

  it.skipIf(!posix)("installs on a stock checkout: checks first, adds and patches, keeps Windows line endings, and changes nothing a second time", () => {
    const f = fork();
    const r = rel.release({ dsrc: f.dsrc, ref: "gm-bridge-7", out: join(f.at, "out"), manifest: f.manifest });
    const install = (...args: string[]) => spawnSync("sh", [join(r.folder, "install.sh"), ...args], { encoding: "utf8" });
    const before = install("--check", f.main);
    expect(before.status).toBe(1);
    expect(before.stdout).toContain("to add       sku.0/sys.server/compiled/game/script/gm/gm_bridge.java");
    expect(before.stdout).toContain("dsrc edits   open");
    expect(existsSync(join(f.main, "dsrc", ADDED[0] as string))).toBe(false);
    const done = install(f.main);
    expect(done.status).toBe(0);
    expect(done.stdout).toContain("Installed GM bridge 7");
    expect(readFileSync(join(f.main, "dsrc", PATCHED[0] as string), "utf8")).toContain('        attachScript(self, "gm.gm_bridge_player");\r\n');
    expect(readFileSync(join(f.main, "dsrc", PATCHED[1] as string), "utf8")).toMatch(/\^gm\$\tname_declined_reserved\t\r\n$/);
    expect(install("--check", f.main)).toMatchObject({ status: 0, stdout: expect.stringContaining("installed: GM bridge 7") });
    expect(install(f.main).status).toBe(0);
    expect(readFileSync(join(f.main, "dsrc", PATCHED[1] as string), "utf8").match(/\^gm\$/g)).toHaveLength(1);

    const script = join(f.main, "dsrc", ADDED[0] as string);
    unlinkSync(script);
    expect(install("--check", f.main)).toMatchObject({
      status: 1,
      stdout: expect.stringContaining("not installed: 1 part(s) to add"),
    });
    expect(install(f.main).status).toBe(0);

    const patched = PATCHED[1] as string;
    write(join(f.main, "dsrc"), patched, "edited outside the installer\r\n");
    const drift = install("--check", f.main);
    expect(drift).toMatchObject({
      status: 1,
      stdout: expect.stringContaining("not installed: 1 part(s) differ from this release"),
      stderr: expect.stringContaining("The dsrc patch does not match this checkout."),
    });
    expect(drift.stderr).toContain(patched);
    expect(readFileSync(join(f.main, "dsrc", patched), "utf8")).toBe("edited outside the installer\r\n");
  });

  it.skipIf(!posix)("changes nothing when a part would not apply: another version of a script is there", () => {
    const f = fork();
    const r = rel.release({ dsrc: f.dsrc, ref: "gm-bridge-7", out: join(f.at, "out"), manifest: f.manifest });
    write(join(f.main, "dsrc"), ADDED[0] as string, "an older bridge\r\n");
    const installer = join(r.folder, "install.sh");
    const check = spawnSync("sh", [installer, "--check", f.main], { encoding: "utf8" });
    expect(check).toMatchObject({
      status: 1,
      stdout: expect.stringContaining("not installed: 1 part(s) differ from this release"),
    });
    const run = spawnSync("sh", [installer, f.main], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("DIFFERENT    sku.0/sys.server/compiled/game/script/gm/gm_bridge.java");
    expect(run.stderr).toContain("nothing was changed");
    expect(existsSync(join(f.main, "dsrc", ADDED[1] as string))).toBe(false);
    expect(readFileSync(join(f.main, "dsrc", PATCHED[0] as string), "utf8")).toBe(f.stock[PATCHED[0] as string]);
  });
});
