// A form's state, held in a store outside React (#433). The form's fields read it, a person's typing changes it,
// and a form tool the Writer calls changes it from outside any component: that is what the store is for.
//
//   the fields (pages/lore.tsx, pages/news.tsx)  ── useStore(store, …) ──▶ draft, steps, marks
//   a person types                               ── set                ──▶ typed
//   a form tool runs                             ── write / refuse     ──▶ written / refusedStep
//   Undo, Undo all                               ── undo / undoTurn    ──▶ undone / undoneTurn
//
// Everything it does is a function of lib/form-state.ts, which has no store and is tested by itself
// (packages/web/form-state.test.ts): this file only keeps the state and hands it to those functions.
import { createStore, type StoreApi } from "zustand/vanilla";
import { asked, loreForm, type Form, type FormState, type LoreDraft } from "./form-state";

export interface FormStore<D> extends FormState<D> {
  /** A person changed one field. */
  set: <K extends keyof D>(key: K, value: D[K]) => void;
  /** The person asks the Writer: the number of the request. */
  ask: () => number;
  /** The Writer set values: the form becomes `next`, and what it replaced is kept for an undo. */
  write: (next: D, line: string) => void;
  /** The Writer was refused: the form stays, and the line says why. */
  refuse: (line: string) => void;
  /** Takes one of the Writer's changes back. */
  undo: (id: number) => void;
  /** Takes back everything the Writer set in the newest request. */
  undoTurn: () => void;
  /** The entry was saved: the form starts again from `next` when one is given, with nothing to take back. */
  saved: (next?: D) => void;
}

export type FormStoreApi<D = LoreDraft> = StoreApi<FormStore<D>>;

/** The store of a form whose entry is cut into parts as `form` says (lib/form-state.ts). */
export function createStoreOf<D>(form: Form<D>, initial: D): FormStoreApi<D> {
  return createStore<FormStore<D>>()((set, get) => ({
    ...form.started(initial),
    set: (key, value) => set((state) => form.typed(state, { [key]: value } as unknown as Partial<D>)),
    ask: () => {
      set((state) => asked(state));
      return get().turn;
    },
    write: (next, line) => set((state) => form.written(state, next, line)),
    refuse: (line) => set((state) => form.refusedStep(state, line)),
    undo: (id) => set((state) => form.undone(state, id)),
    undoTurn: () => set((state) => form.undoneTurn(state)),
    saved: (next) => set((state) => form.saved(next === undefined ? state : { ...state, draft: next })),
  }));
}

/** The store of a lore entry's form. */
export const createFormStore = (initial: LoreDraft): FormStoreApi => createStoreOf(loreForm, initial);
