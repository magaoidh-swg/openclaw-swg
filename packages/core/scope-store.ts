/**
 * Where an arc and the cast apply, checked against the rest of the canon (#197, slice 3): an arc's world changes that
 * place a character of the cast off that character's planets, and a character whose planets shrink while an approved
 * arc places them elsewhere. The rules are pure (scope.ts); this reads the store for them. Used on save and on
 * approval, by the data API and the agents' draft alike.
 */
import { arcOutside, castOutside, castsPlaced, type Scope } from "./scope.js";
import { CANON_STATES, type ContentKind, type Store } from "./store.js";

export interface Scoped {
  id: string;
  kind: ContentKind;
  data: string;
  scope?: Scope;
}

/** What is wrong with where an arc or a cast entry applies, given the canon as it is; none for other kinds. */
export async function scopeProblemsIn(store: Store, c: Scoped): Promise<string[]> {
  if (c.kind === "arc") {
    const problems = arcOutside(c.data, c.scope);
    const named = castsPlaced(c.data);
    if (named.length) {
      const casts = new Map((await store.listContent({ kind: "cast" })).map((x) => [x.id, x.scope]));
      problems.push(...castOutside(c.data, (id) => casts.get(id)));
    }
    return problems;
  }
  if (c.kind === "cast" && c.scope?.planets.length) {
    const problems: string[] = [];
    for (const arc of await store.listContent({ kind: "arc", states: CANON_STATES })) {
      if (!castsPlaced(arc.data).includes(c.id)) continue;
      for (const p of castOutside(arc.data, (id) => (id === c.id ? c.scope : undefined))) problems.push(`the approved arc "${arc.title}" (${arc.id}): ${p}`);
    }
    return problems;
  }
  return [];
}
