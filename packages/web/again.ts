/**
 * The controls of the web application that ask for its password again (#277): what an open
 * deployment (no password, `SWG_MCP_WEB=open`) is told instead, and how the person who runs the
 * service does the same thing without a page.
 *
 * Each of these makes the service as open as a shell on the host, or lets something act with
 * nobody asked, or changes what every turn reads or which program answers it:
 *
 * - a connection key for a mode that holds every tool or one the web application never runs
 *   (`OPERATOR_BLOCKED`: code in the game, QA commands, a restart): the developer and QA modes;
 * - a mode's approval policy set to "nobody is asked" (`none`) or "acts alone" (`autonomous`);
 * - a prompt version made live;
 * - the server's ruleset loosened: Relaxed chosen, or a switch of Custom moved toward Relaxed's value (#322);
 * - under a ruleset that holds them (#323): a test character added, and a grant by hand approved;
 * - a provider's key or address saved on the Settings page (the Studio asks through `/api/again`);
 * - the audit report shown (#333): it names the team's accounts and characters.
 *
 * With a password the request carries it again (`password` in its body), whatever the session.
 * Without one the request is refused with the sentence below. No I/O here.
 */

/** The answer's body when a control asks for the password again; `open`: the deployment has none, and the control is refused. */
export interface AgainRefusal {
  error: string;
  again?: true;
  open?: true;
}

const SET_PASSWORD = "or set SWG_MCP_WEB_PASSWORD in this application's configuration, and this page asks for it";

/** The pages' word for a role in a refusal (as roleWord in apps/web/src/lib/team.ts): "the Game Master", "the Tester key". */
const ROLE_NAMED: Readonly<Record<string, string>> = { support: "Support", gamemaster: "the Game Master", narrator: "the Game Master", staff: "the Sandbox", author: "the Writer", reviewer: "Review feedback", qa: "the Tester key", developer: "the Developer key" };

/** A connection key that opens the game to whoever holds it, on a deployment with no password. */
export const openKeyRefusal = (agent: string, variable: string): string =>
  `This web application has no password, so it never makes a key for ${agent}: whoever holds that key acts on the game through this application. The person who runs this application sets it in its configuration (${variable}), ${SET_PASSWORD}.`;

/** A mode's policy that lets it act with nobody asked, on a deployment with no password. */
export const openPolicyRefusal = (mode: string): string =>
  `This web application has no password, so it never lets ${ROLE_NAMED[mode] ?? mode} act with nobody asked. The person who runs this application sets approvalPolicy for ${mode} in its settings file, ${SET_PASSWORD}.`;

/** The ruleset loosened, on a deployment with no password: what to set instead. */
export const openRulesetRefusal = (switches: readonly string[]): string =>
  `This web application has no password, so it never loosens the server's ruleset (${switches.join("; ")}): it could let any player ask an agent for things. The person who runs this application sets SWG_MCP_RULESET (official, relaxed or custom) and, under custom, rules in the settings file, then takes back what was saved here with "Use the configuration", ${SET_PASSWORD}.`;

/** A test character added under a ruleset that holds the list, on a deployment with no password. */
export const openTestListRefusal = (names: readonly string[]): string =>
  `This web application has no password, and this server's ruleset holds the test list: a test character is exempt from every rule, so ${names.join(", ")} cannot be put on it from here. The person who runs this application sets testCharacters in the settings file and takes back the list saved here, ${SET_PASSWORD}.`;

/** A grant by hand the ruleset held, on a deployment with no password. */
export const OPEN_BY_HAND_REFUSAL = `This web application has no password, so it never approves a grant by hand that this server's ruleset held: a second click is not a check. Refuse it, or make the gift with the game's own commands, ${SET_PASSWORD}.`;

/** The audit report, on a deployment with no password (#333). */
export const OPEN_AUDIT_REFUSAL = `This web application has no password, so it never shows the audit report: it names the team's accounts and characters, and what was given to whom. The owner reads it with the Developer key (the tool audit), ${SET_PASSWORD}.`;

/** A prompt version made live, on a deployment with no password. */
export const OPEN_PROMPT_REFUSAL = `This web application has no password, so it never makes a prompt version live: every turn of that name or job would read it. Keep the version as a draft, ${SET_PASSWORD}.`;

/** A provider's key or address on the Settings page, on a deployment with no password. The Studio says it. */
export const OPEN_PROVIDER_REFUSAL = `This web application has no password, so it never saves a provider's key or address: the model of every turn could be changed to a program that reads players' tells. The person who runs the Studio sets STUDIO_MODEL_PROVIDER, STUDIO_MODEL_API_KEY (or STUDIO_MODEL_BASE_URL) in its configuration, ${SET_PASSWORD}.`;

/** The service's line at start when its web application is open with actions on: what a visitor can and cannot do. */
export const openWebLine =
  "the web application is OPEN with actions on: whoever reaches its port can run the tools the Tools page offers, approve what waits, and change names, modes, budgets and models' jobs. It cannot make a Developer or QA key, let a mode act with nobody asked, loosen the ruleset, make a prompt version live, or save a provider's key or address: those need SWG_MCP_WEB_PASSWORD, or the configuration";

/** What a control asks when the password was not given with it. */
export const againAsk = (what: string): string => `Type the web application's password again to ${what}.`;

/**
 * Whether a request may go on: undefined when it may, or the answer to send. `password` is the
 * deployment's (undefined: open); `given` is what the request carried in its body.
 */
export function againCheck(password: string | undefined, given: unknown, what: string, openRefusal: string, same: (a: string, b: string) => boolean): AgainRefusal | undefined {
  if (password === undefined) return { error: openRefusal, open: true };
  if (typeof given !== "string" || !given) return { error: againAsk(what), again: true };
  if (!same(given, password)) return { error: "That is not the web application's password.", again: true };
  return undefined;
}
