// The Agents page's rules, without React: the scopes a lesson can have, their limits, and a line on
// how full each is. No imports, so it is tested as it is (packages/web/lessons.test.ts), and held to
// the service's own numbers there.

export const LESSON_LIMITS = { text: 200, all: 10, scope: 20 } as const;

/** The most lessons the store gives a page (`listLessons`). */
export const LESSONS_READ = 1000;

/** A lesson's state, as a list's select reads it. */
export const lessonStateWords = (state: string): string => (state === "retired" ? "retired" : "active");

/** What a lessons list's text filter looks in. */
export const lessonFindText = (l: { n: number; text: string; by: string; scope: string }): string => `${l.n} ${l.text} ${l.by} ${l.scope}`;

/** The scopes that are not one name's, in the order the page shows them, with their words. */
export const SCOPES: ReadonlyArray<readonly [string, string]> = [
  ["all", "Every job of the Studio"],
  ["job:chat", "Studio chat"],
  ["job:story", "Writing a story"],
  ["job:arc", "Writing an arc"],
  ["job:review", "Reviewing feedback"],
  ["names", "Every name in game"],
];

/** One name's scope (`name:support`), or one name's use of a tool (`name:support:ticket`). */
export const nameScope = (name: string, tool?: string) => `name:${name.trim().toLowerCase()}${tool ? `:${tool}` : ""}`;

/** The tool a name's scope is for, or undefined for the whole name; undefined too for a scope of another name. */
export function toolOf(scope: string, name: string): string | undefined {
  const own = nameScope(name);
  return scope.startsWith(`${own}:`) ? scope.slice(own.length + 1) : undefined;
}

/** Whether a lesson belongs to a name: the name's own, or one of its tools'. */
export const isNames = (scope: string, name: string) => scope === nameScope(name) || scope.startsWith(`${nameScope(name)}:`);

/** A lesson's scope as a page names it (#330): "every name in game", "Support", "Support's use of ticket", "Writing a story". */
export function scopeWords(scope: string): string {
  if (scope === "names") return "every name in game";
  const listed = SCOPES.find(([s]) => s === scope)?.[1];
  if (listed) return listed;
  const m = /^name:([^:]+)(?::(.+))?$/.exec(scope);
  if (m) return m[2] ? `${m[1]}'s use of ${m[2]}` : `the name ${m[1]}`;
  return scope;
}

/** "3 of 10 active: the next run of every job of the Studio gets them, oldest first." */
export function scopeLine(scope: string, active: number, shown?: string): string {
  const them = active === 1 ? "it" : "them";
  if (scope === "names") return `${active} of ${LESSON_LIMITS.all} active: the next turn of every name in game gets ${them}, oldest first.`;
  const name = /^name:([^:]+)$/.exec(scope)?.[1];
  if (name)
    return `${active} of ${LESSON_LIMITS.scope} active, with those for one of its tools: the next turn of ${shown ?? name} gets ${them}, after those for every name; a lesson for one tool is given with that tool.`;
  const max = scope === "all" ? LESSON_LIMITS.all : LESSON_LIMITS.scope;
  const who = scope === "all" ? "every job of the Studio" : shown ? `"${shown}"` : `the ${scope.replace(/^job:/, "")} job`;
  return `${active} of ${max} active: the next run of ${who} gets ${them}${scope === "all" ? "" : ", after those for every job"}, oldest first.`;
}
