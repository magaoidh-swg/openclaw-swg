// The Names and Tells pages' rules: who may use a name and what was decided about a tell, in plain
// words. No imports, so it is tested as it is (packages/web/names.test.ts).

/** Who may use a name: the list the service knows (packages/core/route.ts). */
export const ACCESS = ["everyone", "staff", "list"] as const;
export type Access = (typeof ACCESS)[number];

export const ACCESS_WORDS: Record<Access, { label: string; means: string }> = {
  everyone: { label: "Everyone", means: "Any player's tell is taken. Nothing is asked of the game." },
  staff: { label: "The server's team", means: "Only a character whose account is in the game's own admin table. The game is asked, and what it cannot confirm is refused." },
  list: { label: "The characters you name", means: "Only the characters on this name's list." },
};

export const accessWords = (access: string) => ACCESS_WORDS[(ACCESS as readonly string[]).includes(access) ? (access as Access) : "everyone"];

/** Who may use this name, as one phrase: "everyone", "the server's team", "kira and tobin". */
export function accessText(name: { access: string; characters: readonly string[] }): string {
  if (name.access === "staff") return "the server's team";
  if (name.access !== "list") return "everyone";
  const who = name.characters;
  if (!who.length) return "nobody (its list is empty)";
  return who.length === 1 ? (who[0] as string) : `${who.slice(0, -1).join(", ")} and ${who[who.length - 1]}`;
}

/** Why a tell was refused, for a person. */
export const REASON_WORDS: Record<string, string> = {
  no_name: "No such name",
  off: "The name is switched off",
  not_allowed: "The sender may not use this name",
  self: "Sent by one of the names themselves",
  empty: "No text",
};

/** What was decided about a tell, in a few words: "Would go to Support (support)", "Refused: no such name". */
export function decisionText(tell: { decision: string; reason: string; name?: string; mode?: string }): string {
  if (tell.decision === "routed") return `Would go to ${tell.name ?? "a name"}${tell.mode ? ` (${tell.mode})` : ""}`;
  const why = REASON_WORDS[tell.reason] ?? tell.reason;
  return `Refused: ${why.charAt(0).toLowerCase()}${why.slice(1)}`;
}

/** What the service does with the inbox, from its setting `tellIntake`. */
export function intakeText(intake: string): string {
  if (intake === "answer-refusals") return "This service reads the game's tells, records where each would go, and tells a refused sender why, at most once in ten minutes. Nothing else answers a player from here yet.";
  if (intake === "record") return "This service reads the game's tells and records where each would go. It says nothing to players: no name answers from here yet.";
  return "This service does not read the game's tells.";
}

/**
 * What stops this form from being saved, as a sentence; undefined when nothing does. The service
 * checks again (packages/core/route.ts): this is so the person hears it before they press Save.
 */
export function nameProblem(form: { name: string; mode: string; access: string; characters: string }, modes: ReadonlyArray<{ name: string; title: string; everyTool: boolean }>): string | undefined {
  if (!form.name.trim()) return "Give the name players type after /tell.";
  if (!/^[A-Za-z][A-Za-z0-9'-]{1,39}$/.test(form.name.trim())) return "A name is one word of 2 to 40 letters, digits, ' or -, starting with a letter.";
  const mode = modes.find((m) => m.name === form.mode);
  if (!mode) return "Choose the mode this name is bound to.";
  if (mode.everyTool && form.access === "everyone") return `The ${mode.title} mode holds every tool, and a player's words must never reach it: choose the server's team or a list of characters, or another mode.`;
  if (form.access === "list" && !form.characters.trim()) return "Name at least one character who may use it.";
  return undefined;
}
