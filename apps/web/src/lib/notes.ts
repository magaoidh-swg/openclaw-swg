// The Players section's rules, without React: the limits of a note and how notes are grouped by
// character and name. No imports, so it is tested as it is (packages/web/notes.test.ts), and held to
// the service's own numbers there (packages/core/notes.ts).

export const NOTE_LIMITS = { text: 200, perName: 20 } as const;

/** What the page needs of a note. */
export interface NoteLike {
  n: number;
  player: string;
  name: string;
}

/** The characters that have notes, A to Z, each with its notes grouped by name, A to Z, oldest first. */
export function byCharacter<T extends NoteLike>(notes: readonly T[]): Array<{ player: string; names: Array<{ name: string; notes: T[] }> }> {
  const players = [...new Set(notes.map((x) => x.player))].sort();
  return players.map((player) => {
    const mine = notes.filter((x) => x.player === player);
    const names = [...new Set(mine.map((x) => x.name))].sort();
    return { player, names: names.map((name) => ({ name, notes: mine.filter((x) => x.name === name).sort((a, b) => a.n - b.n) })) };
  });
}

/** "3 of 20: the next conversation with Support starts with them." */
export function notesLine(count: number, name: string): string {
  return `${count} of ${NOTE_LIMITS.perName}: the next conversation with ${name} starts with ${count === 1 ? "it" : "them"}.`;
}

/** A character's first name as the service keys it, or undefined when it cannot be one. */
export function characterKey(v: string): string | undefined {
  const p = v.trim().toLowerCase();
  return /^[a-z][a-z'-]{0,39}$/.test(p) ? p : undefined;
}
