// The first-run setup's steps, without React (#329): what is true on this server for each, and which
// are done. Tested as it is (packages/web/setup.test.ts). The service decides when the setup is
// offered (packages/core/setup.ts); this says what each step shows.

export type StepId = "game" | "rules" | "key" | "names" | "tell";

export interface SetupFacts {
  /** What the service could say about the game: the bridge's own words, or why it could not ask. Undefined: not read yet. */
  game?: { ok: boolean; text: string };
  /** Where the ruleset came from: unset until a person or the configuration chose one. */
  rulesetFrom?: string;
  ruleset?: string;
  /** The Studio's providers: whether one has a key or an address it needs; undefined when the Studio does not answer. */
  providers?: ReadonlyArray<{ id: string; label: string; has_key: boolean; needs_key: boolean; needs_url: boolean; base_url: string | null }>;
  /** The names of the server, with the agent each is bound to. */
  names: ReadonlyArray<{ name: string; mode: string; on: boolean; answers: boolean }>;
  /** The newest turns: one that ended done means an agent answered a tell. */
  turns: ReadonlyArray<{ name: string; state: string }>;
}

export interface Step {
  id: StepId;
  title: string;
  done: boolean;
  /** What is true now, in one sentence. */
  now: string;
}

/** A provider that can be used: its key, or its address for one that needs only that. */
const usable = (p: NonNullable<SetupFacts["providers"]>[number]) => (p.needs_key ? p.has_key : !p.needs_url || Boolean(p.base_url));

export function setupSteps(f: SetupFacts): Step[] {
  const answered = f.names.filter((n) => n.on && n.answers);
  const keyed = f.providers?.filter(usable) ?? [];
  const told = f.turns.find((t) => t.state === "done");
  return [
    {
      id: "game",
      title: "Connect the game",
      done: f.game?.ok === true,
      now: f.game ? f.game.text : "Asking the game…",
    },
    {
      id: "rules",
      title: "Choose a ruleset",
      done: f.rulesetFrom !== undefined && f.rulesetFrom !== "unset",
      now: f.rulesetFrom === undefined ? "This server has no ruleset to choose." : f.rulesetFrom === "unset" ? "No ruleset is chosen yet: until one is, this server is held to Official, the strictest." : `This server's ruleset is ${f.ruleset ?? "chosen"}.`,
    },
    {
      id: "key",
      title: "Add a model's key",
      done: keyed.length > 0,
      now: f.providers === undefined ? "The Studio service is not answering: no model can be set up until it does." : keyed.length ? `A model can be reached through ${keyed.map((p) => p.label).join(" and ")}.` : "No provider has a key yet: no agent can answer a player.",
    },
    {
      id: "names",
      title: "Name the agents in game",
      done: answered.length > 0,
      now: answered.length ? `Players can write to ${answered.map((n) => n.name).join(", ")}.` : "No agent has a name in game yet: a tell reaches nobody.",
    },
    {
      id: "tell",
      title: "A first tell",
      done: told !== undefined,
      now: told ? `${told.name} answered a tell.` : answered.length ? `In game, a test character writes /tell ${answered[0]?.name} hello: the answer shows here.` : "Once an agent has a name, a tell to it is answered here.",
    },
  ];
}

/** The step to open first: the first that is not done; none when all are. */
export const nextStep = (steps: readonly Step[]): StepId | undefined => steps.find((s) => !s.done)?.id;

/** The names the setup offers each agent (decision 13.1: "GM" for the Game Master on a new installation). */
export const SUGGESTED_NAMES: Readonly<Record<string, string>> = { support: "Support", gamemaster: "GM", staff: "Sandbox" };
