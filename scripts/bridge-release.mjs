#!/usr/bin/env node
// Assemble a release of the game's side of swg-gamemaster (the GM bridge) from given commits of the
// SWG Source forks: the new script files whole, the edits to stock files as patches, the install
// script and its instructions, a release.json, per-file checksums, and a .tar.gz with its SHA-256.
//
//   node scripts/bridge-release.mjs --dsrc <checkout of swgsource-dsrc> --ref <commit or tag>
//        [--src <checkout of swgsource-src> --src-ref <commit or tag>] [--out <folder>] [--manifest <file>]
//
// It reads only: `git show` and `git diff` in the checkouts, at the commits given. bridge/manifest.json
// says which files make the bridge; a commit that changed any other file of the game since the
// upstream base is refused, naming it, so the manifest cannot fall behind the fork.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");

/** The arguments, as --name value pairs. */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument ${a}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${a} needs a value`);
    out[a.slice(2)] = value;
    i++;
  }
  return out;
}

const git = (dir, args) => execFileSync("git", ["-C", dir, ...args], { maxBuffer: 256 * 1024 * 1024 });
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/**
 * The full commit a ref names in a checkout: a tag, a commit, a local branch, or a branch a fresh clone has only as
 * origin/<branch> (the forks' default branch is not the bridge's). Throws when it names none.
 */
function commitOf(dir, ref) {
  for (const name of [ref, `origin/${ref}`]) {
    try {
      return execFileSync("git", ["-C", dir, "rev-parse", "--verify", "--quiet", `${name}^{commit}`], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      // the next name
    }
  }
  throw new Error(`${ref} is not a commit, tag or branch of ${dir}`);
}

/** The files a commit changed since the upstream base, compared with what the manifest names. */
function unlisted(dir, base, ref, listed) {
  const changed = git(dir, ["diff", "--name-only", base, ref]).toString().split("\n").filter(Boolean);
  return { extra: changed.filter((f) => !listed.includes(f)), missing: listed.filter((f) => !changed.includes(f)) };
}

export function release(o) {
  // --manifest: another manifest, for the tests' made-up forks
  const manifest = JSON.parse(readFileSync(o.manifest ?? join(repo, "bridge", "manifest.json"), "utf8"));
  if (!o.dsrc || !o.ref) throw new Error("--dsrc <checkout> and --ref <commit or tag> are required");
  if ((o.src === undefined) !== (o["src-ref"] === undefined)) throw new Error("--src and --src-ref go together");
  const d = manifest.dsrc;
  const dsrcCommit = commitOf(o.dsrc, o.ref);
  commitOf(o.dsrc, d.base);
  const listed = [...d.added, ...d.patched.map((p) => p.path)];
  const off = unlisted(o.dsrc, d.base, dsrcCommit, listed);
  if (off.extra.length) throw new Error(`the fork changed files the manifest does not name (add them to bridge/manifest.json, or leave them out of the fork): ${off.extra.join(", ")}`);
  if (off.missing.length) throw new Error(`files the manifest names are not changed at ${o.ref}: ${off.missing.join(", ")}`);

  const versionFile = git(o.dsrc, ["show", `${dsrcCommit}:${d.version}`]).toString();
  const bridge = Number(/\bVERSION\s*=\s*(\d+)\s*;/.exec(versionFile)?.[1]);
  const protocol = Number(/\bPROTOCOL\s*=\s*(\d+)\s*;/.exec(versionFile)?.[1]);
  if (!Number.isInteger(bridge) || !Number.isInteger(protocol)) throw new Error(`${d.version} at ${o.ref} has no VERSION or PROTOCOL`);

  const name = `gm-bridge-${bridge}`;
  const out = resolve(o.out ?? "release");
  const root = join(out, name);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const files = [];
  const put = (rel, buf, mode) => {
    const at = join(root, rel);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, buf);
    if (mode) chmodSync(at, mode);
    files.push({ path: rel, sha256: sha256(buf), bytes: buf.length });
  };

  // the bridge's own files, whole, exactly as the fork has them (the game's files have Windows line endings)
  for (const path of d.added) put(`files/dsrc/${path}`, git(o.dsrc, ["show", `${dsrcCommit}:${path}`]));
  // the edits to the game's own files, as one patch against the upstream base
  put("patches/dsrc.patch", git(o.dsrc, ["diff", "--binary", "--full-index", d.base, dsrcCommit, "--", ...d.patched.map((p) => p.path)]));

  let srcCommit;
  if (o.src) {
    const s = manifest.src;
    srcCommit = commitOf(o.src, o["src-ref"]);
    commitOf(o.src, s.base);
    const soff = unlisted(o.src, s.base, srcCommit, s.patched.map((p) => p.path));
    if (soff.extra.length) throw new Error(`the src fork changed files the manifest does not name: ${soff.extra.join(", ")}`);
    if (soff.missing.length) throw new Error(`src files the manifest names are not changed at ${o["src-ref"]}: ${soff.missing.join(", ")}`);
    put("patches/src.patch", git(o.src, ["diff", "--full-index", s.base, srcCommit, "--", ...s.patched.map((p) => p.path)]));
  }

  put("install.sh", readFileSync(join(repo, "bridge", "install.sh")), 0o755);
  put("README.md", readFileSync(join(repo, "bridge", "README.md")));

  const info = {
    name,
    bridge,
    protocol,
    dsrc: { repository: d.repository, ref: o.ref, commit: dsrcCommit, base: d.base, added: d.added, patched: d.patched },
    ...(srcCommit ? { src: { repository: manifest.src.repository, ref: o["src-ref"], commit: srcCommit, base: manifest.src.base, patched: manifest.src.patched } } : {}),
    files,
  };
  put("release.json", Buffer.from(`${JSON.stringify(info, null, 2)}\n`));
  writeFileSync(join(root, "SHA256SUMS"), files.map((f) => `${f.sha256}  ${f.path}`).join("\n") + "\n");

  // the archive, made with relative paths (GNU tar and bsdtar alike), and its checksum
  const archive = `${name}.tar.gz`;
  rmSync(join(out, archive), { force: true });
  execFileSync("tar", ["-czf", archive, name], { cwd: out });
  const sum = sha256(readFileSync(join(out, archive)));
  writeFileSync(join(out, `${archive}.sha256`), `${sum}  ${archive}\n`);
  return { name, bridge, protocol, dsrcCommit, srcCommit, folder: root, archive: join(out, archive), sha256: sum, files: files.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const r = release(parseArgs(process.argv.slice(2)));
    console.log(`${r.name}: bridge ${r.bridge}, protocol ${r.protocol}, swgsource-dsrc ${r.dsrcCommit}${r.srcCommit ? `, swgsource-src ${r.srcCommit}` : " (no chat server patch: --src not given)"}`);
    console.log(`${r.files} files in ${r.folder}`);
    console.log(`${r.archive}\nsha256 ${r.sha256}`);
  } catch (e) {
    console.error(`bridge-release: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
