// The Studio's conversation behind a form's box (components/describe-box.tsx, #480). Every ask from a form (Fill
// in the form, Suggest) is a turn in a conversation of the Studio, so that a second ask in the same box knows the
// first. That conversation is the box's working memory, not one a person opened: the Studio marks each ask that
// comes with a form, does not list a conversation of such asks only on the Studio page, and forgets it a day after
// its last ask (FORM_ASK_KEPT in apps/studio/src/studio/forms.py). A page left open longer than that would ask in a
// conversation that is gone, so the box starts a new one when its last ask is half that time back.
// Tested in packages/web/form-ask.test.ts.

/** The conversation a box asks in, and when it last asked there (milliseconds, as Date.now() gives them). */
export interface FormAsk {
  id: string;
  at: number;
}

/** How long after its last ask a box still asks in the same conversation: half of what the Studio keeps it. */
export const FORM_ASK_REUSED_MS = 12 * 60 * 60 * 1000;

/** The conversation to ask in now, or none: a new one is made (the first ask, or the last one is too long ago). */
export function askIn(last: FormAsk | undefined, now: number): string | undefined {
  return last && now - last.at < FORM_ASK_REUSED_MS ? last.id : undefined;
}
