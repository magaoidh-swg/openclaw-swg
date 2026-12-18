// What the Writer's panel says of the page it is beside (#481): on a page with a form the Writer can fill in, which
// form that is and what happens to what it writes; elsewhere, what it does from any page. The panel does not tell
// the Writer which page is open, and its words must not say it does: on a page with no form it knows only what
// the person types. No React, and the kinds' own words.
// Tested in packages/web/writer-words.test.ts.
import { KINDS, type ContentKind } from "./kinds";

/** The open form, as far as these words read it. */
export interface FormSaid {
  /** A kind of lore entry, or `news` for a headline. */
  kind: string;
  /** The saved entry the form changes. */
  entry?: string;
}

export interface PanelWords {
  /** In the composer's row, in place of what a person is making: the form says that. */
  label: string;
  /** What that label means, for whoever points at it and for a screen reader. */
  about: string;
  /** Under the greeting of an empty conversation. */
  welcome: string;
}

/** What a form holds, as a person reads it in a sentence: "a new theme", "the saved character", "a headline". */
function held(form: FormSaid): string {
  if (form.kind === "news") return "a headline";
  const label = form.kind in KINDS ? KINDS[form.kind as ContentKind].label : form.kind.replace(/_/g, " ");
  return form.entry ? `the saved ${label}` : `a new ${label}`;
}

/** What the panel says on this page: with the form that is open, or with none. */
export function formWords(form: FormSaid | undefined): PanelWords {
  if (!form) {
    return {
      label: "",
      about: "",
      welcome: "Ask about the game or the lore, or say what you want written: a story, an arc, a theme, an event, a character, a place. The Writer saves what it writes as a draft; it cannot change the game or approve anything.",
    };
  }
  const what = held(form);
  const after = form.kind === "news" ? "publish it yourself" : "save it yourself";
  const only = form.entry ? " It changes only what you ask for." : "";
  return {
    label: "This form",
    about: `The Writer sees the form on this page, ${what}, and fills it in.${only} It saves nothing: you read what it wrote, change it, then ${after}.`,
    welcome: `Say what you want in the form on this page, ${what}, and the Writer fills it in.${only} It saves nothing: read what it wrote, change it, then ${after}.`,
  };
}
