/**
 * A drafted lesson or prompt version, read against the built-in rules it would sit under (issue #144, as its verifying
 * agent found: the review job drafted a lesson telling Support to work out a direction, which its own prompt forbids).
 *
 * The built-in rules are the sentences of a mode's built-in prompt that forbid or require something ("never", "do not",
 * "only", "always", "cannot"). A draft "goes against" a rule it shares two or more words of substance with, and a
 * prompt version also against a rule it no longer holds. It is a pointer for the person who decides, shown on the
 * draft: it decides nothing, and what the service holds (roles, approvals, budgets) holds whatever a lesson says.
 * No I/O and no model here.
 */

/** Words that carry nothing of what a rule is about. */
const STOP = new Set(
  "a about after again all also an and any are as at be been before being but by can cannot could did do does doing done each even every for from give given gives had has have he her his how if in into is it its just like may me more most must my never no nor not of on once one only or other our out over own same say says she should so some such than that the their them then there these they this those through to too under until up upon very was we were what when where which while who whom why will with without would you your yourself".split(" "),
);
/** Words every prompt of this server uses, which say nothing about what one rule is about. */
const EVERYWHERE = new Set(
  "player players answer answers tell tells tool tools call calls server agent agents game turn turns give giving given".split(" "),
);
/** What makes a sentence of a prompt a rule. */
const RULE = /\b(never|not|no|nobody|nothing|only|always|cannot|can't|don't|do not|must)\b/i;
/** Most rules named on one draft. */
export const AGAINST_MAX = 3;

/** The words of substance of a text, each by its first five letters (so a plural, a verb's ing or ed, match their word). */
export function substance(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z'-]+/g) ?? []) {
    const word = raw.replace(/'s?$/, "");
    if (word.length < 4 || STOP.has(word) || EVERYWHERE.has(word)) continue;
    out.add(word.slice(0, 5));
  }
  return out;
}

/** The rules of a built-in prompt: each sentence of it that forbids or requires something, as written. */
export function rulesOf(builtIn: string): string[] {
  const sentences = builtIn
    .split(/\n+/)
    .map((line) => line.replace(/^\s*-\s*/, "").trim())
    .flatMap((line) => line.split(/(?<=[.;:!?])\s+(?=[A-Z])/))
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(sentences.filter((s) => RULE.test(s)))];
}

const shared = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w));
const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export interface Against {
  /** Rules the draft shares words of substance with: read them together before approving. */
  touches: string[];
  /** A prompt version: rules of the built-in prompt it no longer holds. */
  drops: string[];
}

/**
 * The built-in rules a draft goes against. `kind` lesson: the rules it touches. `kind` prompt: the rules it touches in
 * sentences of its own (not copied from the built-in prompt), and the rules it no longer holds.
 */
export function againstRules(kind: "lesson" | "prompt", draft: string, builtIn: string): Against {
  const rules = rulesOf(builtIn);
  if (!rules.length) return { touches: [], drops: [] };
  // a prompt version is read for what it adds: its lines that are not the built-in prompt's own
  const own = kind === "prompt" ? draft.split(/\n+/).filter((line) => !plain(builtIn).includes(plain(line.replace(/^\s*-\s*/, "")))).join("\n") : draft;
  const words = substance(own);
  const touches = rules.filter((rule) => shared(words, substance(rule)).length >= 2).slice(0, AGAINST_MAX);
  const drops = kind === "prompt" ? rules.filter((rule) => !plain(draft).includes(plain(rule))).slice(0, AGAINST_MAX) : [];
  return { touches, drops };
}
