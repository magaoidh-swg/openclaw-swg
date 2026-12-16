// The Memory page's rules, without React: the scopes a lesson can have, their limits, and a line on
// how full each is. No imports, so it is tested as it is (packages/web/lessons.test.ts), and held to
// the service's own numbers there.

export const LESSON_LIMITS = { text: 200, all: 10, scope: 20 } as const;

/** The scopes, in the order the page shows them, with their words. */
export const SCOPES: ReadonlyArray<readonly [string, string]> = [
  ["all", "Every job of the Studio"],
  ["job:chat", "Studio chat"],
  ["job:story", "Writing a story"],
  ["job:arc", "Writing an arc"],
];

/** "3 of 10 active: the next run of every job of the Studio gets them, oldest first." */
export function scopeLine(scope: string, active: number): string {
  const max = scope === "all" ? LESSON_LIMITS.all : LESSON_LIMITS.scope;
  const who = scope === "all" ? "every job of the Studio" : `the ${scope.replace(/^job:/, "")} job`;
  return `${active} of ${max} active: the next run of ${who} gets ${active === 1 ? "it" : "them"}${scope === "all" ? "" : ", after those for every job"}, oldest first.`;
}
