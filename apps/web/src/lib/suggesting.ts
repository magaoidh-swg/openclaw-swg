// What a form's fields need to offer a suggestion (#433): given by the form that holds the store and the box, read
// by the Suggest button beside a field and by the suggestion under it (components/suggest.tsx). What a suggestion
// is and how it is held to the form's rules is lib/suggest.ts.
import { createContext, useContext } from "react";
import type { Suggestions } from "./suggest";

export interface Suggesting {
  /** The fields this form offers a suggestion for. Empty where the Writer cannot be asked (no Studio, or it does not answer). */
  fields: readonly string[];
  /** Asks the Writer for a value for one field. */
  ask: (field: string) => void;
  /** The Writer is at work, on a suggestion or on the form: nothing else can be asked now. */
  busy: boolean;
  /** The field a suggestion is being written for. */
  asking?: string;
  suggestions: Suggestions;
  /** Puts a suggestion into the form. */
  use: (field: string) => void;
  dismiss: (field: string) => void;
}

const NONE: Suggesting = { fields: [], ask: () => undefined, busy: false, suggestions: {}, use: () => undefined, dismiss: () => undefined };

export const SuggestingContext = createContext<Suggesting>(NONE);

export const useSuggesting = (): Suggesting => useContext(SuggestingContext);
