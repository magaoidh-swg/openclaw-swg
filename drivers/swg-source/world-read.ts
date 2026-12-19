/**
 * `world action=read` (bridge 10, docs/design/gm-bridge-protocol.md, "Reading objects back"; #557): where objects the
 * bridge placed stand, read from the game server that holds them. Read only, no lease, at most READ_MAX ids a call.
 *
 *   OK w5 scene=tatooine read=2 | oid=123 here=1 in=0 cell=none x=3470 y=12 z=-4850 template=object/... change=c7 lease=mk3v9q2 | oid=456 here=0
 *
 * No I/O here: the reply's words, and the sentence the service writes after it placed a world object.
 */

/** Most object ids one `world action=read` takes. */
export const READ_MAX = 3;

/** One entry of the reply: `here=0` (this game server holds no object of the bridge's by that id), or where it is. */
export interface ObjectRead {
  oid: string;
  here: boolean;
  /** The cell or container that holds it; "0" in the world. */
  in?: string;
  /** The name of the cell it stands in; "none" outdoors. */
  cell?: string;
  x?: number;
  y?: number;
  z?: number;
  template?: string;
  /** Its `gm_world` tag (what `world` and `lair` placed); "none" otherwise. */
  change?: string;
  /** The lease it was placed under; "none" when it carries no stamp. */
  lease?: string;
}

/** The words an entry of an object the game server holds always carries (the protocol's): without one, nothing is said of it. */
export const READ_FIELDS = ["in", "cell", "x", "y", "z", "template", "change", "lease"] as const;

/**
 * The reply of `world action=read` (the text after `OK <id> `), or undefined for words this service does not know: an
 * entry of an object held (`here=1`) that lacks any of READ_FIELDS, or a coordinate that is not a number, is not known.
 */
export function parseWorldRead(text: string): { scene: string; read: number; objects: ObjectRead[] } | undefined {
  const [head, ...entries] = text.trim().split(" | ");
  const h = /^scene=(\S*) read=(\d+)$/.exec((head ?? "").trim());
  if (!h) return undefined;
  const objects: ObjectRead[] = [];
  for (const entry of entries) {
    const f = new Map<string, string>();
    for (const word of entry.trim().split(/\s+/)) {
      const eq = word.indexOf("=");
      if (eq > 0) f.set(word.slice(0, eq), word.slice(eq + 1));
    }
    const oid = f.get("oid");
    const here = f.get("here");
    if (!oid || (here !== "0" && here !== "1")) return undefined;
    if (here === "0") {
      objects.push({ oid, here: false });
      continue;
    }
    if (READ_FIELDS.some((k) => !f.get(k))) return undefined;
    const [x, y, z] = (["x", "y", "z"] as const).map((k) => Number(f.get(k)));
    if (![x, y, z].every((v) => Number.isFinite(v))) return undefined;
    objects.push({ oid, here: true, in: f.get("in"), cell: f.get("cell"), x, y, z, template: f.get("template"), change: f.get("change"), lease: f.get("lease") });
  }
  if (objects.length !== Number(h[2])) return undefined;
  return { scene: h[1] ?? "", read: Number(h[2]), objects };
}

/**
 * One reply of `world action=read`, held to what was asked: the planet's own game server (`scene`) and exactly the
 * object ids sent, each once. Anything else (another scene, an id not asked, one missing or twice, words not known) is
 * not established: its reason, never a default.
 */
export function readAnswer(text: string, scene: string, asked: readonly string[]): { objects: ObjectRead[] } | { notEstablished: string } {
  const said = parseWorldRead(text);
  if (!said) return { notEstablished: `the game answered in words this service does not know: ${text.trim().slice(0, 160) || "(nothing)"}` };
  if (said.scene !== scene) return { notEstablished: `the game server that answered is ${said.scene || "unnamed"}, not ${scene}` };
  const ids = said.objects.map((o) => o.oid);
  const extra = ids.filter((oid) => !asked.includes(oid));
  const missing = asked.filter((oid) => !ids.includes(oid));
  const twice = ids.filter((oid, i) => ids.indexOf(oid) !== i);
  if (extra.length || missing.length || twice.length) {
    const why = [extra.length ? `named ${extra.join(", ")}, which was not asked` : "", missing.length ? `did not name ${missing.join(", ")}` : "", twice.length ? `named ${[...new Set(twice)].join(", ")} twice` : ""].filter(Boolean);
    return { notEstablished: `the game's answer ${why.join(" and ")}` };
  }
  return { objects: said.objects };
}

/** How far from the point it was placed at an object may stand before the read-back says so (the game's own rounding). */
export const READ_NEAR_M = 3;

/**
 * One object, as the read-back says it: where it stands (outdoors, in a cell, in a container), how far from where it was
 * placed when that is more than READ_NEAR_M, and a tag or a lease that is not what the service gave it.
 */
export function readLine(o: ObjectRead, want: { change?: string; x?: number; z?: number }): string {
  const parts = [`${o.oid} at ${o.x ?? "?"} ${o.z ?? "?"}`];
  // said only from what the game said: a field it did not give says nothing, never "outdoors"
  if (o.cell && o.cell !== "none") parts.push(`in the cell "${o.cell}"`);
  else if (o.in && o.in !== "0") parts.push(`inside container ${o.in}`);
  else if (o.cell === "none" && o.in === "0") parts.push("outdoors");
  else parts.push("where it stands is not established");
  if (want.x !== undefined && want.z !== undefined && o.x !== undefined && o.z !== undefined) {
    const m = Math.round(Math.hypot(o.x - want.x, o.z - want.z));
    if (m > READ_NEAR_M) parts.push(`${m} m from where it was placed (${want.x} ${want.z})`);
  }
  if (want.change && o.change !== want.change) parts.push(`tagged for ${o.change && o.change !== "none" ? `change ${o.change}` : "no change"}, not ${want.change}`);
  if (o.lease === "none") parts.push("stamped with no lease, so the end of the lease does not remove it");
  return parts.join(", ");
}
