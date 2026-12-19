// The state of a folding list of a story's or an arc's parts (#590): which parts are open, kept while the person
// stays on the page, and opened by what the form tells (a refused save, a problem of the Writer's, a jump from
// "Still needed", a change the Writer made). The rules are lib/parts.ts; the list is components/parts.tsx.
import { createContext, useCallback, useContext, useState } from "react";
import { allOpen, firstOpen, movedOpen, named, opened, partWhere, removedOpen, toggled, type PartsTold } from "./parts";

/** What the form tells its folding lists (lib/parts.ts, `told`). None: nothing to open. */
export const PartsToldContext = createContext<PartsTold>({ texts: [], seq: 0 });

/** Where the list is inside the parts around it, as the service names it: "quest 2 step 3". */
export const PartWhereContext = createContext("");

export const useWhere = (): string => useContext(PartWhereContext);

export interface Parts {
  count: number;
  /** Where each part is: "quest 2 step 3". */
  where: (i: number) => string;
  isOpen: (i: number) => boolean;
  toggle: (i: number) => void;
  openAll: () => void;
  closeAll: () => void;
  /** Open these as well. */
  show: (parts: Iterable<number>) => void;
  /** The list changed under the person's hand: keep what was open where it now is. */
  moved: (from: number, to: number) => void;
  removed: (i: number) => void;
  /** A part was added at the end: it opens. */
  added: () => void;
  /** How many are folded. */
  shut: number;
}

/**
 * Which of a list's parts are open. `one` is what a part is called ("step", "phase"), for where it is; `active` is the
 * part that runs now, which a long list opens with; `marked` says which parts the Writer set, and a part that becomes
 * marked opens.
 */
export function useParts(count: number, one: string, options: { active?: number; marked?: readonly boolean[] } = {}): Parts {
  const within = useWhere();
  const told = useContext(PartsToldContext);
  const where = useCallback((i: number) => partWhere(within, one, i), [within, one]);
  // what the list opens with: by its length, and the parts the form's last telling names (a list drawn after it was told)
  const start = useCallback(
    (): Set<number> => opened(firstOpen(count, options.active), Array.from({ length: count }, (_, i) => i).filter((i) => named(told.texts, partWhere(within, one, i)))),
    [count, options.active, told.texts, within, one],
  );
  // undefined until the list first has parts: a list the Writer fills later opens by the same rule
  const [state, setState] = useState<Set<number> | undefined>(() => (count ? start() : undefined));
  const open = state ?? (count ? start() : new Set<number>());
  const set = useCallback((change: (open: Set<number>) => Set<number>) => setState((old) => change(old ?? start())), [start]);

  // What changed since the last draw opens parts. Each is kept as it was last seen, and a change is taken while
  // drawing (React's way to adjust state to a new prop), never in an effect after it.
  // What the form told: each part it names.
  const [toldSeen, setToldSeen] = useState(told.seq);
  if (told.seq !== toldSeen) {
    setToldSeen(told.seq);
    const hit = Array.from({ length: count }, (_, i) => i).filter((i) => named(told.texts, where(i)));
    if (hit.length) set((old) => opened(old, hit));
  }
  // The part that runs now, when the run moves on to it.
  const [activeSeen, setActiveSeen] = useState(options.active);
  if (options.active !== activeSeen) {
    setActiveSeen(options.active);
    if (options.active !== undefined) set((old) => opened(old, [options.active as number]));
  }
  // A part the Writer set: a person reads what it wrote.
  const markedKey = (options.marked ?? []).map((m) => (m ? 1 : 0)).join("");
  const [markedSeen, setMarkedSeen] = useState(markedKey);
  if (markedKey !== markedSeen) {
    setMarkedSeen(markedKey);
    const hit = [...markedKey].flatMap((m, i) => (m === "1" && markedSeen[i] !== "1" ? [i] : []));
    if (hit.length) set((old) => opened(old, hit));
  }

  return {
    count,
    where,
    isOpen: (i) => open.has(i),
    toggle: (i) => set((old) => toggled(old, i)),
    openAll: () => setState(allOpen(count)),
    closeAll: () => setState(new Set()),
    show: (parts) => set((old) => opened(old, parts)),
    moved: (from, to) => set((old) => movedOpen(old, from, to)),
    removed: (i) => set((old) => removedOpen(old, i)),
    added: () => set((old) => opened(old, [count])),
    shut: Math.max(0, count - [...open].filter((i) => i < count).length),
  };
}

/**
 * After the form told its lists to open the parts a text names: bring the innermost of them into view and give its
 * button the keyboard. Its lists open on the next draw, so this waits for it.
 */
export function revealNamed(text: string): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const hits = [...document.querySelectorAll<HTMLElement>("[data-part]")].filter((el) => named([text], el.dataset.part ?? ""));
      const deepest = hits.sort((a, b) => (b.dataset.part ?? "").length - (a.dataset.part ?? "").length)[0];
      if (!deepest) return;
      deepest.scrollIntoView({ block: "center" });
      deepest.querySelector<HTMLElement>("[data-part-button]")?.focus({ preventScroll: true });
    }),
  );
}
