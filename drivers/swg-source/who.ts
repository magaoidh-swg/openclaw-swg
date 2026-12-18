/**
 * A character's side and level, read out of what the GM bridge already answers (#496). No verb is added for it:
 *
 *   situation → under CHARACTER: "profession: Smuggler (smuggler_1a), level 34" and "faction: Rebel (combatant), war rank 3"
 *               (gm_bridge_player.java, factionOf: "<Faction> (special forces)", "<Faction> (combatant)", "on leave", "neutral")
 *   inspect   → "level=34 profession=smuggler_1a faction=Rebel …": the game's factions.getFaction, which answers nothing
 *               (written "null") for a character who is neutral or on leave
 *
 * A character on leave counts as neutral: the game itself reports no faction for them. What cannot be read is left
 * out, never guessed: the caller treats a missing word as not known (packages/core/scope.ts, Who). Pure.
 */
import type { Side, Who } from "../../packages/core/scope.js";

/** The side a faction word of the bridge names; undefined for a word this does not know. */
export function sideOf(word: string | undefined): Side | undefined {
  if (word === undefined) return undefined;
  const w = word
    .trim()
    .toLowerCase()
    .replace(/,.*$/, "")
    .replace(/\s*\(.*$/, "")
    .trim();
  if (w === "rebel" || w === "imperial") return w;
  // no faction at all, on leave, or the game's own nothing as Java writes it
  if (w === "neutral" || w === "on leave" || w === "null") return "neutral";
  return undefined;
}

const levelOf = (digits: string | undefined): number | undefined => {
  const n = Number(digits);
  return digits !== undefined && Number.isInteger(n) && n >= 1 && n <= 90 ? n : undefined;
};

/** The lines of one part of a situation report: from its heading to the next heading. */
function part(report: string, heading: string): string[] {
  const lines = report.split(/\r?\n/);
  const at = lines.indexOf(heading);
  if (at < 0) return [];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => /^[A-Z][A-Z ]+(\(.*\))?$/.test(l));
  return end < 0 ? rest : rest.slice(0, end);
}

/** The side and the level a situation report gives for its character; a word it does not give is left out. */
export function whoInSituation(report: string): Pick<Who, "side" | "level"> {
  const lines = part(report, "CHARACTER");
  const side = sideOf(lines.map((l) => /^faction: (.+)$/.exec(l)?.[1]).find((v) => v !== undefined));
  const level = levelOf(lines.map((l) => /^profession: .*, level (\d+)$/.exec(l)?.[1]).find((v) => v !== undefined));
  return { ...(side ? { side } : {}), ...(level !== undefined ? { level } : {}) };
}

/** The side and the level of an inspect reply; a word it does not give is left out. */
export function whoInInspect(text: string): Pick<Who, "side" | "level"> {
  const side = sideOf(/(?:^|\s)faction=(\S+)/.exec(text)?.[1]);
  const level = levelOf(/(?:^|\s)level=(\d+)(?=\s|$)/.exec(text)?.[1]);
  return { ...(side ? { side } : {}), ...(level !== undefined ? { level } : {}) };
}
