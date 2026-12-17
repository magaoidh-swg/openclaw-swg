/**
 * The first-run setup of a new installation (#329): when it is offered, and when the first choice of a
 * ruleset needs no password again. Pure: the data API asks the store and calls these.
 *
 * The setup is offered while the store holds no name and no turn and nobody has finished it (the
 * setting `setup.done`). A running server that upgrades holds names or turns, so it never sees the
 * setup uninvited; a person opens it from the Settings page.
 */

/** The setting that ends the setup: "done" once a person finished or skipped it. */
export const SETUP_DONE_KEY = "setup.done";

export interface SetupState {
  /** Names in the store, of any agent, answered here or not. */
  names: number;
  /** Turns in the store, of any state. */
  turns: number;
  done: boolean;
}

/** Whether the setup is offered on the first page: a fresh store that nobody has set up. */
export const setupOffered = (s: SetupState): boolean => !s.done && s.names === 0 && s.turns === 0;

/**
 * Whether choosing a ruleset asks for no password again (decision 10.3): the first choice on a fresh store, where there
 * is nothing to loosen. Only with a password: on an open deployment a looser ruleset is still set in the configuration,
 * as everywhere else, because whoever reaches the page first could choose it.
 */
export const firstChoiceFree = (s: SetupState & { rulesetFrom: string; password: boolean }): boolean => s.password && s.rulesetFrom === "unset" && s.names === 0 && s.turns === 0;
