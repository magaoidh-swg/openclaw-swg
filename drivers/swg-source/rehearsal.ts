/**
 * The rules of a rehearsal that need no game (#334): who is near a character, read from the game's own report.
 *
 * `situation` lists the players within a range under NEARBY, one line each, `player: <name>, <profession> <level>,
 * <faction>, <distance> m`, or `players: none` (gm_bridge_player.java:1326-1347). A game master in god mode and a
 * hidden player are not listed by the game.
 */

/** How near another player may not be when a rehearsal places something: a scene's cast stands within a few metres. */
export const REHEARSAL_RANGE = 32;

/** The players listed as near in a situation report, lower case; undefined when the report has no NEARBY part. */
export function nearbyPlayers(situation: string): string[] | undefined {
  const lines = situation.split("\n").map((l) => l.replace(/\r$/, ""));
  const at = lines.findIndex((l) => /^NEARBY\b/.test(l));
  if (at < 0) return undefined;
  const names: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (/^[A-Z][A-Z ]+\b/.test(line) && !line.startsWith("player")) break; // the next part
    const m = /^player: ([^,]+),/.exec(line.trim());
    if (m?.[1]) names.push(m[1].trim().toLowerCase());
  }
  return names;
}
