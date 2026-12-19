/**
 * Typed tools over the Core3 fork's game master module (custom_scripts/screenplays/game_master):
 * `inspect`, `player`, `grant` and `spawn`. The Lua is written here, from checked arguments, and
 * never by a model: these are the tools a turn of the runner may hold (the staff mode, roles.ts),
 * which never holds `eval`, `lua`, `console` or `sql` (issue #240). Every change names the
 * character it acts on as `player`, so a mode's target rule reads it; what is given goes through
 * the gift keeper (packages/core/gifts.ts) and is held to the cap, the bulk count and the budgets.
 */
import { NeedsApproval, needsPerson, ownRequest } from "../../packages/core/approvals.js";
import type { GiftKeeper } from "../../packages/core/gifts.js";
import { rulesetNow } from "../../packages/core/ruleset-now.js";
import { capsHeld } from "../../packages/core/ruleset.js";
import { ERROR_PREFIX, textResult, type ToolDefinition } from "../../packages/core/tool.js";
import { luaString } from "./gm.js";
import type { SwgServer, SwgSettings } from "./server.js";
import { docLines } from "./tool-docs.js";

const CHARACTER = /^[A-Za-z][A-Za-z'-]{0,39}$/;
/** An object template a character can carry: under object/tangible/, never a shared_ client template. */
const ITEM_TEMPLATE = /^object\/tangible\/(?:[a-z0-9_]+\/)*[a-z0-9_]+\.iff$/;
/** Templates no gift may name: terminals (the character builder among them). */
const NEVER_GIVEN = /^object\/tangible\/terminal\//;
const MOBILE = /^[a-z0-9_]{1,80}$/;
/** A Core3 planet runs from -8192 to 8192 on each axis. */
const WORLD_EDGE = 8000;
export const SPAWN_MAX = 10;
export const SPAWN_DISTANCE_DEFAULT = 12;
export const ITEMS_MAX = 20;
export const CREDITS_MAX = 1_000_000;

/** The tag under which the creatures spawned for one character are kept, so that `spawn action=clear` removes them. */
export const staffEvent = (player: string) => `staff_${player.trim().toLowerCase()}`;

class StaffRefusal extends Error {}

function playerOf(v: unknown): string {
  const name = typeof v === "string" ? v.trim() : "";
  if (!CHARACTER.test(name)) throw new StaffRefusal("player: a character's first name");
  return name;
}

function isProtected(settings: Pick<SwgSettings, "protectedCharacters">, name: string): boolean {
  return settings.protectedCharacters.some((p) => p.toLowerCase() === name.toLowerCase());
}

/** What the module's description of a character holds (game_master.lua, `describe`). */
interface Described {
  name?: string;
  first_name?: string;
  zone?: string;
  x?: number;
  y?: number;
  z?: number;
  parent_id?: string;
  level?: number;
  posture?: number;
  faction?: number;
  cash?: number;
  bank?: number;
  dead?: boolean;
  in_combat?: boolean;
  ham?: Array<{ value?: number; max?: number }>;
}

const round = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : undefined);

function describeText(d: Described): string {
  const where = d.zone ? `${d.zone} at x=${round(d.x)} y=${round(d.y)}${d.parent_id ? " (inside a building or a ship)" : " (outdoors)"}` : "nowhere the game can say";
  const ham = (d.ham ?? []).map((h, i) => `${["health", "action", "mind"][i] ?? i} ${round(h.value) ?? "?"}/${round(h.max) ?? "?"}`).join(", ");
  return [
    `${d.first_name ?? d.name ?? "?"}: ${where}`,
    `level ${d.level ?? "?"}${d.dead ? ", dead" : ""}${d.in_combat ? ", in combat" : ""}`,
    `credits ${round(d.cash) ?? "?"} cash, ${round(d.bank) ?? "?"} bank`,
    ham ? `HAM: ${ham}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The module's answer in words: ok, or its stable error code with what it named. */
function failure(result: Record<string, unknown>): string | undefined {
  if (result.ok !== false) return undefined;
  const code = typeof result.error === "string" ? result.error : "failed";
  if (code === "player_not_loaded") return `the character is not in the world now (${String(result.name ?? "")}): they must be online`;
  if (code === "protected_character") return "the game refused: it is a protected character";
  if (code === "player_not_online") return "the character is not online: a move to another planet needs them in the world";
  return `the game refused: ${code}${result.field ? ` (${String(result.field)})` : ""}${result.message ? `: ${String(result.message)}` : ""}`;
}

/** A planet as the game names its zones; space is not offered (the module refuses it). */
const PLANET = /^[a-z][a-z0-9_]{1,39}$/;

function planetOf(v: unknown): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const planet = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!PLANET.test(planet) || planet.includes("space")) throw new StaffRefusal("planet: a ground planet as the game names it, such as naboo; leave it out for the planet the character is on");
  return planet;
}

/**
 * What a dry run of a warp to another planet says, in words; undefined when the server would move the character there.
 * A server whose module has no zone argument (before magaoidh-swg/swgemu-Core3#118) either refuses the field or ignores
 * it and answers for the planet the character is on: both are "cannot move between planets", never a move.
 */
export function crossPlanetRefusal(dry: Record<string, unknown>, planet: string): string | undefined {
  if (dry.ok === false) {
    if (dry.error === "zone_not_loaded") return `${planet} is not loaded on this server, so nobody can be moved there. Nothing was moved`;
    if (dry.error === "bad_argument" && (dry.field === undefined || dry.field === "zone")) return "this server cannot move between planets: its game master module does not take a planet. Nothing was moved; a warp on the character's own planet still works";
    return `${failure(dry) ?? "the game refused"}. Nothing was moved`;
  }
  if (dry.zone !== planet) return "this server cannot move between planets: its game master module does not take a planet. Nothing was moved; a warp on the character's own planet still works";
  return undefined;
}

type Server = Pick<SwgServer, "act" | "scriptExists" | "mobileExists">;

/** Positions on a ring around a point, `distance` metres out, one for each creature. */
export function ring(x: number, y: number, count: number, distance: number): Array<{ x: number; y: number; heading: number }> {
  return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count;
    const px = Math.round((x + distance * Math.cos(a)) * 10) / 10;
    const py = Math.round((y + distance * Math.sin(a)) * 10) / 10;
    // facing the centre
    const heading = Math.round((((Math.atan2(x - px, y - py) * 180) / Math.PI + 360) % 360) * 10) / 10;
    return { x: px, y: py, heading };
  });
}

export function createStaffTools(settings: SwgSettings, server: Server, gifts: GiftKeeper): ToolDefinition[] {
  /** Are gifts held to the reward caps and the budgets now (the ruleset's switch `caps`, #426)? */
  const capsNow = async (): Promise<boolean> => capsHeld(await rulesetNow(settings));
  async function look(name: string, signal?: AbortSignal): Promise<Described> {
    const { result } = await server.act(`inspect ${name}`, () => `return inspect(${luaString(name)}, 0)`, { read: true }, signal);
    const why = failure(result);
    if (why) throw new StaffRefusal(why);
    const d = result as Described;
    if (!d.zone && !d.first_name && !d.name) throw new StaffRefusal(`${name} is not in the world now: they must be online`);
    return d;
  }

  // A protected character waits for a person, but for what it asked for itself in a turn its own tell started (#511):
  // the ruleset's "What a player may ask for themselves" decided that before the tool ran, as for any player.
  const guard = (name: string, what: string) => {
    if (isProtected(settings, name) && !ownRequest(name)) needsPerson(`${name} is a protected character, and this is ${what}`);
  };

  function tool(def: Omit<ToolDefinition, "execute">, run: (p: Record<string, unknown>, signal?: AbortSignal) => Promise<string>): ToolDefinition {
    return {
      ...def,
      description: [def.description, ...docLines(def.name)].join("\n"),
      async execute(_id, params, signal) {
        try {
          return textResult(await run(params, signal));
        } catch (e) {
          // A call that waits for a person is the service's to park (mcp.ts): it is not an error of the tool.
          if (e instanceof NeedsApproval) throw e;
          return textResult(`${ERROR_PREFIX}${e instanceof Error ? e.message : String(e)}`);
        }
      },
    };
  }

  return [
    tool(
      {
        name: "inspect",
        label: "Look a character up",
        description: "Read-only. Where a character is in the world (planet, position, outdoors or inside), their level, credits, HAM, and whether they are dead or in combat. The character must be online.",
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["player"],
          properties: { player: { type: "string", description: "The character's first name, e.g. Ann." } },
        },
      },
      async (p, signal) => describeText(await look(playerOf(p.player), signal)),
    ),
    tool(
      {
        name: "player",
        label: "Move or revive a character",
        description: [
          "Change where a character stands, or bring them back. The character must be online.",
          "- warp: to x, y outdoors (the ground height is found by the game), on the planet they are on, or on planet when it names another one the server has loaded (naboo, tatooine, corellia, …). The server is asked first whether it can: a planet it has not loaded, or a server that cannot move between planets, is refused and nobody is moved.",
          "- revive: full health, action and mind, wounds gone, standing; also for a character who is not dead.",
          "A protected character's own request follows the rule for what a player may ask for themselves. Other changes to it are held for approval.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["action", "player"],
          properties: {
            action: { type: "string", enum: ["warp", "revive"] },
            player: { type: "string", description: "The character's first name." },
            x: { type: "number", description: `warp: east-west, from -${WORLD_EDGE} to ${WORLD_EDGE}. Take it from inspect or from a place you looked up.` },
            y: { type: "number", description: `warp: north-south, from -${WORLD_EDGE} to ${WORLD_EDGE}.` },
            planet: { type: "string", description: "warp: another planet to move them to, as the game names it (naboo). Leave out for the planet they are on. Not a space zone." },
          },
        },
      },
      async (p, signal) => {
        const name = playerOf(p.player);
        if (p.action === "revive") {
          guard(name, "a revive");
          const { result } = await server.act(`revive ${name}`, (m) => `return ${m}:_revive({player = ${luaString(name)}})`, { allowProtected: isProtected(settings, name) }, signal);
          return failure(result) ? `${ERROR_PREFIX}${failure(result)}` : `${name} is revived.`;
        }
        if (p.action !== "warp") throw new StaffRefusal("action: warp or revive");
        const x = typeof p.x === "number" && Number.isFinite(p.x) ? p.x : undefined;
        const y = typeof p.y === "number" && Number.isFinite(p.y) ? p.y : undefined;
        if (x === undefined || y === undefined || Math.abs(x) > WORLD_EDGE || Math.abs(y) > WORLD_EDGE) throw new StaffRefusal(`warp: x and y, each from -${WORLD_EDGE} to ${WORLD_EDGE}`);
        const planet = planetOf(p.planet);
        guard(name, "a warp");
        const before = await look(name, signal);
        // Another planet (magaoidh-swg/swgemu-Core3#118): asked first as a dry run, which moves nothing. The server
        // checks the planet is loaded; a server without the zone argument refuses it or ignores it, and an ignored
        // zone would move the character on the planet they are on: so the dry run must name the planet it would go to.
        if (planet && planet !== before.zone) {
          const dry = (await server.act(`warp ${name} to ${planet}, a dry run`, (m) => `return ${m}:_move({player = ${luaString(name)}, zone = ${luaString(planet)}, x = ${x}, y = ${y}, z = "auto", parent = 0, dry = true})`, { read: true }, signal)).result;
          const cannot = crossPlanetRefusal(dry, planet);
          if (cannot) return `${ERROR_PREFIX}${cannot}`;
          const { result } = await server.act(
            `warp ${name} from ${before.zone ?? "?"} to ${planet} ${x} ${y}`,
            (m) => `return ${m}:_move({player = ${luaString(name)}, zone = ${luaString(planet)}, x = ${x}, y = ${y}, z = "auto", parent = 0})`,
            { allowProtected: isProtected(settings, name) },
            signal,
          );
          const why = failure(result);
          if (why) return `${ERROR_PREFIX}${why}`;
          return `${name} is warped to ${planet} at x=${Math.round(x)} y=${Math.round(y)}, from ${before.zone ?? "?"} x=${round(before.x)} y=${round(before.y)}.`;
        }
        const { result } = await server.act(
          `warp ${name} on ${before.zone ?? "?"} to ${x} ${y}`,
          (m) => `return ${m}:_move({player = ${luaString(name)}, x = ${x}, y = ${y}, z = "auto", parent = 0})`,
          { allowProtected: isProtected(settings, name) },
          signal,
        );
        const why = failure(result);
        if (why) return `${ERROR_PREFIX}${why}`;
        return `${name} is warped to x=${Math.round(x)} y=${Math.round(y)} on ${before.zone ?? "their planet"}, from x=${round(before.x)} y=${round(before.y)}.`;
      },
    ),
    tool(
      {
        name: "grant",
        label: "Give credits or an item",
        description: [
          "Give a character credits (cash) or items into their inventory. The character must be online.",
          `- credits: amount, from 1 to ${CREDITS_MAX}. More than ${settings.creditsCap} at once waits for a person.`,
          `- item: template, an object under object/tangible/ that the server's scripts define (check with find path=object first), and count (1 to ${ITEMS_MAX}, default 1). More than ${settings.bulkCount} at once waits for a person. Terminals are never given.`,
          `Every gift is recorded on the Given page. With reward caps and budgets on, it counts against the character's day (${settings.budgetCharacterDay} credits' worth, with each item counting as 1,000) and the agent's day (${settings.budgetAgentDay}). A gift over either budget is held for approval.`,
          "A protected character's own request follows the rule for what a player may ask for themselves. Other gifts to it are held for approval.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "player"],
          properties: {
            kind: { type: "string", enum: ["credits", "item"] },
            player: { type: "string", description: "The character's first name." },
            amount: { type: "integer", minimum: 1, maximum: CREDITS_MAX, description: "credits: how many credits, e.g. 5000." },
            template: { type: "string", description: "item: the object's template, e.g. object/tangible/food/crafted/dessert_bofa_treat.iff." },
            count: { type: "integer", minimum: 1, maximum: ITEMS_MAX, description: "item: how many. Default 1." },
          },
        },
      },
      async (p, signal) => {
        const name = playerOf(p.player);
        if (p.kind === "credits") {
          const amount = typeof p.amount === "number" && Number.isInteger(p.amount) ? p.amount : NaN;
          if (!(amount >= 1 && amount <= CREDITS_MAX)) throw new StaffRefusal(`credits: amount, a whole number from 1 to ${CREDITS_MAX}`);
          guard(name, `a gift of ${amount} credits`);
          if (amount > settings.creditsCap && (await capsNow())) needsPerson(`${amount} credits to ${name} is above the cap of ${settings.creditsCap}`);
          await gifts.holdToBudget(name, [{ what: `${amount} credits`, gifts: [{ kind: "credits", amount }] }], undefined, signal);
          const { result } = await server.act(`grant ${amount} credits to ${name}`, (m) => `return ${m}:_give({player = ${luaString(name)}, credits = ${amount}})`, { allowProtected: isProtected(settings, name) }, signal);
          const why = failure(result);
          if (why) return `${ERROR_PREFIX}${why}`;
          await gifts.recordGift(name, { kind: "credits", amount }, "given", undefined);
          return `${name} is given ${amount} credits (cash; they had ${round(result.previous as number) ?? "?"}).`;
        }
        if (p.kind !== "item") throw new StaffRefusal("kind: credits or item");
        const template = typeof p.template === "string" ? p.template.trim() : "";
        if (!ITEM_TEMPLATE.test(template) || /\/shared_[^/]*$/.test(template)) throw new StaffRefusal("item: template, an object under object/tangible/ ending .iff, and not a shared_ template");
        if (NEVER_GIVEN.test(template)) throw new StaffRefusal(`${template} is a terminal: terminals are never given`);
        const count = p.count === undefined ? 1 : typeof p.count === "number" && Number.isInteger(p.count) ? p.count : NaN;
        if (!(count >= 1 && count <= ITEMS_MAX)) throw new StaffRefusal(`item: count, from 1 to ${ITEMS_MAX}`);
        if (!(await server.scriptExists(template.replace(/\.iff$/, ".lua"), signal))) throw new StaffRefusal(`the server's scripts do not define ${template}: look it up with find path=object first`);
        guard(name, `a gift of ${count} ${template}`);
        if (count > settings.bulkCount && (await capsNow())) needsPerson(`${count} objects to ${name} is a bulk grant (more than ${settings.bulkCount})`);
        await gifts.holdToBudget(name, [{ what: `${count} ${template}`, gifts: [{ kind: "item", name: template, amount: count }] }], undefined, signal);
        const { result } = await server.act(
          `grant ${count} ${template} to ${name}`,
          (m) => `local out = {}\nfor i = 1, ${count} do\n  local r = ${m}:_give({player = ${luaString(name)}, template = ${luaString(template)}})\n  if not r.ok then return r end\n  out[#out + 1] = r.item\nend\nreturn {ok = true, action = "give", items = out}`,
          { allowProtected: isProtected(settings, name), itemBudget: count },
          signal,
        );
        const why = failure(result);
        if (why) return `${ERROR_PREFIX}${why}`;
        await gifts.recordGift(name, { kind: "item", name: template, amount: count }, "given", undefined);
        return `${name} is given ${count} ${template} into their inventory.`;
      },
    ),
    tool(
      {
        name: "spawn",
        label: "Creatures around a character",
        description: [
          "Creatures around a character, outdoors, for them to fight; and clearing them away. The character must be online.",
          `- place: template (a creature the server's scripts name under mobile/, e.g. rancor; check with find path=mobile), count (1 to ${SPAWN_MAX}, default 1), distance in metres (5 to 60, default ${SPAWN_DISTANCE_DEFAULT}). They stand on a ring around the character, facing them, and do not respawn.`,
          "- list: the creatures spawned for that character that are still kept.",
          "- clear: remove every creature spawned for that character.",
          "A character inside a building or a ship is refused: they step outside first.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["action", "player"],
          properties: {
            action: { type: "string", enum: ["place", "list", "clear"] },
            player: { type: "string", description: "The character the creatures are around (and kept for)." },
            template: { type: "string", description: "place: the creature's name in the server's mobile scripts, e.g. rancor." },
            count: { type: "integer", minimum: 1, maximum: SPAWN_MAX, description: "place: how many. Default 1." },
            distance: { type: "number", minimum: 5, maximum: 60, description: `place: metres from the character. Default ${SPAWN_DISTANCE_DEFAULT}.` },
          },
        },
      },
      async (p, signal) => {
        const name = playerOf(p.player);
        const event = staffEvent(name);
        if (p.action === "list" || p.action === "clear") {
          const fn = p.action === "list" ? "_list" : "_sweep";
          const { result } = await server.act(`spawn ${p.action} for ${name}`, (m) => `return ${m}:${fn}({event = ${luaString(event)}})`, { read: p.action === "list" }, signal);
          const why = failure(result);
          if (why) return `${ERROR_PREFIX}${why}`;
          const count = typeof result.count === "number" ? result.count : 0;
          if (p.action === "clear") return count ? `${count} creature(s) spawned for ${name} removed.` : `nothing spawned for ${name} was left to remove.`;
          const objects = Array.isArray(result.objects) ? (result.objects as Array<{ template?: string; zone?: string }>) : [];
          return objects.length ? `${objects.length} spawned for ${name}:\n${objects.map((o) => `${o.template ?? "?"} on ${o.zone ?? "?"}`).join("\n")}` : `nothing spawned for ${name} is kept.`;
        }
        if (p.action !== "place") throw new StaffRefusal("action: place, list or clear");
        const template = typeof p.template === "string" ? p.template.trim() : "";
        if (!MOBILE.test(template)) throw new StaffRefusal("place: template, a creature's name in the mobile scripts (letters, digits and _), e.g. rancor");
        const count = p.count === undefined ? 1 : typeof p.count === "number" && Number.isInteger(p.count) ? p.count : NaN;
        if (!(count >= 1 && count <= SPAWN_MAX)) throw new StaffRefusal(`place: count, from 1 to ${SPAWN_MAX}`);
        const distance = p.distance === undefined ? SPAWN_DISTANCE_DEFAULT : typeof p.distance === "number" && p.distance >= 5 && p.distance <= 60 ? p.distance : NaN;
        if (Number.isNaN(distance)) throw new StaffRefusal("place: distance, from 5 to 60 metres");
        if (!(await server.mobileExists(template, signal))) throw new StaffRefusal(`the server's scripts name no creature ${template}: look it up with find path=mobile first`);
        const at = await look(name, signal);
        if (at.parent_id) return `${ERROR_PREFIX}${name} is inside a building or a ship: creatures are spawned outdoors, so they step outside first`;
        if (!at.zone || typeof at.x !== "number" || typeof at.y !== "number") return `${ERROR_PREFIX}where ${name} stands cannot be read now`;
        const points = ring(at.x, at.y, count, distance);
        const list = points.map((q) => `{x = ${q.x}, y = ${q.y}, heading = ${q.heading}}`).join(", ");
        const { result } = await server.act(
          `spawn ${count} ${template} around ${name} on ${at.zone}`,
          (m) =>
            `local out = {}\nfor _, q in ipairs({${list}}) do\n  local r = ${m}:_spawn({kind = "mobile", zone = ${luaString(at.zone!)}, template = ${luaString(template)}, x = q.x, y = q.y, z = "auto", heading = q.heading, parent = 0, event = ${luaString(event)}})\n  if not r.ok then r.spawned = out return r end\n  out[#out + 1] = r.tag\nend\nreturn {ok = true, action = "spawn", spawned = out}`,
          { spawnBudget: count },
          signal,
        );
        const why = failure(result);
        const done = Array.isArray(result.spawned) ? result.spawned.length : 0;
        if (why) return `${ERROR_PREFIX}${why}${done ? `; ${done} were spawned before it stopped (spawn action=clear removes them)` : ""}`;
        return `${done} ${template} spawned around ${name} on ${at.zone}, ${distance} m out. spawn action=clear player=${name} removes them.`;
      },
    ),
  ];
}
