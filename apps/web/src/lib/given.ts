// What a turn was given for itself (#436): the turn's own part of its prompt, kept with the turn when the runner
// claimed it, as the Turns page words it. Pure: no React.

/** The heading of the block on a turn's card, collapsed until a person opens it. */
export const GIVEN_SUMMARY = "What this turn was given";

/** Whether a turn's card offers the block: a turn that was never claimed was given nothing. */
export const givenShown = (turn: { state: string; started?: string }): boolean => turn.state !== "queued" && turn.started !== undefined;

/**
 * The sentence above the kept text, or the one that stands for it when nothing was kept. `prompt` is the turn's
 * `prompt` ("v2", "built-in"): the part every turn of the name shares, named by its version and not kept again here.
 */
export function givenAbout(given: string | undefined, prompt?: string): string {
  if (given === undefined)
    return "Nothing of it was kept: this turn started before the update that keeps what a turn is given (store migration 44), or it could not be written.";
  const shared = prompt === undefined ? "the name's prompt" : prompt === "built-in" ? "the built-in prompt" : prompt.startsWith("v") ? `prompt ${prompt}` : "the name's prompt";
  return `What this application wrote into the model's instructions for this turn alone, as it was given: who asked, the turn's limits, where the player stood, a rehearsal they have running, the player's open tickets for Support, and the notes kept about them. The rest, the same for every turn of this name, is ${shared} with its lessons. The runner adds the date or time after it.`;
}

/** Whether the kept text was cut at the service's limit (the line `givenCut` in packages/core/turns.ts writes). */
export const givenWasCut = (given: string): boolean => /\n… \(cut: \d+ more characters were given to the model and not kept\)$/.test(given);
