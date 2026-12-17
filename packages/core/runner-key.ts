/**
 * The runner's key (#283): what the Studio's runner signs in to /runner with (claim a turn and get
 * its token, a player's kept conversation, a turn's end, a review), and what the game master service
 * and the Studio share for the Studio's own routes (a character's voice, the news, the scenario
 * turns). It is not the author mode's MCP key: a program given that one to write drafts cannot
 * answer players or read their conversations.
 *
 * Set by SWG_MCP_RUNNER_KEY (or the file SWG_MCP_RUNNER_KEY_FILE). Unset, nothing is derived: the
 * author token keeps opening /runner as before, so that an upgrade does not stop a running stack,
 * and the service says so in its log. No I/O here but the file reader it is given.
 */

/** The shortest key accepted, as for every token of the configuration. */
export const RUNNER_KEY_MIN = 24;

/** What the service's log says while the author token is also the runner's key. */
export const RUNNER_KEY_SHARED =
  "the runner has no key of its own (SWG_MCP_RUNNER_KEY): the author token (SWG_MCP_TOKEN_AUTHOR) also opens /runner, so whoever holds it can claim any player's turn and read their conversations. Set GM_RUNNER_KEY in .env (openssl rand -hex 32): the compose file gives it to the service and the Studio";

/** The runner's key: its own, or the author token when none is set (`own` false); undefined when there is neither. */
export interface RunnerKey {
  key?: string;
  own: boolean;
  /** For the log, once at start. */
  warning?: string;
}

export function runnerKeyOf(env: NodeJS.ProcessEnv, author: string | undefined, readFile: (path: string) => string): RunnerKey {
  const set = env.SWG_MCP_RUNNER_KEY?.trim() || (env.SWG_MCP_RUNNER_KEY_FILE ? readFile(env.SWG_MCP_RUNNER_KEY_FILE).trim() : "");
  if (set) {
    if (set.length < RUNNER_KEY_MIN) throw new Error(`SWG_MCP_RUNNER_KEY must be at least ${RUNNER_KEY_MIN} characters`);
    if (set === author) return { key: set, own: true, warning: "SWG_MCP_RUNNER_KEY is the same as the author token: it keeps them apart only when the two differ (openssl rand -hex 32)" };
    return { key: set, own: true };
  }
  return { ...(author ? { key: author } : {}), own: false, ...(author ? { warning: RUNNER_KEY_SHARED } : {}) };
}
