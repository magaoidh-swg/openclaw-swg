// A lore entry's form, held in a store outside React (#433). The form's fields read it, a person's typing changes
// it, and a form tool the Writer calls changes it from outside any component: that is what the store is for.
//
//   the fields (pages/lore.tsx)  ── useStore(store, …) ──▶ draft
//   a person types               ── set / setData      ──▶ typed
//   a form tool runs             ── write / refuse     ──▶ written / refusedStep
//   Undo, Undo all               ── undo / undoTurn    ──▶ undone / undoneTurn
//
// Everything it does is a function of lib/form-state.ts, which has no store and is tested by itself
// (packages/web/form-state.test.ts): this file only keeps the state and hands it to those functions.
import { createStore, type StoreApi } from "zustand/vanilla";
import { asked, refusedStep, saved, started, typed, undone, undoneTurn, written, type FormState, type LoreDraft } from "./form-state";

export interface FormStore extends FormState {
  /** A person changed one field. */
  set: <K extends keyof LoreDraft>(key: K, value: LoreDraft[K]) => void;
  /** The person asks the Writer: the number of the request. */
  ask: () => number;
  /** The Writer set values: the form becomes `next`, and what it replaced is kept for an undo. */
  write: (next: LoreDraft, line: string) => void;
  /** The Writer was refused: the form stays, and the line says why. */
  refuse: (line: string) => void;
  /** Takes one of the Writer's changes back. */
  undo: (id: number) => void;
  /** Takes back everything the Writer set in the newest request. */
  undoTurn: () => void;
  /** The entry was saved. */
  saved: () => void;
}

export type FormStoreApi = StoreApi<FormStore>;

export function createFormStore(initial: LoreDraft): FormStoreApi {
  return createStore<FormStore>()((set, get) => ({
    ...started(initial),
    set: (key, value) => set((state) => typed(state, { [key]: value })),
    ask: () => {
      set((state) => asked(state));
      return get().turn;
    },
    write: (next, line) => set((state) => written(state, next, line)),
    refuse: (line) => set((state) => refusedStep(state, line)),
    undo: (id) => set((state) => undone(state, id)),
    undoTurn: () => set((state) => undoneTurn(state)),
    saved: () => set((state) => saved(state)),
  }));
}
