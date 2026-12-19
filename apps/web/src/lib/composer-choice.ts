// The Writers' room chat's choice as the composer shows it (#483): one small control for what a person is making, one
// for the model that reads as the model and its effort and opens the four choices. What each control reads as,
// what its menu offers and where a problem is said. No React; the choice itself and what changing it keeps are
// lib/chat-choice.ts. Tested in packages/web/composer-choice.test.ts.
import { EFFORT_WORDS, MAKING, THINKING_WORDS, missing, usable, type ChatChoice, type ProviderLike, type Thinking } from "./chat-choice";

/** A choice before anything is chosen: what the model's menu starts from when Settings holds no model for the chat. */
export const NOTHING_CHOSEN: ChatChoice = { job: "chat", provider: "", model: "", effort: "default", thinking: "default" };

/** An effort under the label "Effort" and beside a model's name: the word alone. */
const EFFORTS: Record<string, string> = { default: "Default", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Maximum" };
export const effortWord = (effort: string): string => EFFORTS[effort] ?? effort;

/** The thinking switch under the label "Thinking". */
export const THINKING_CHOICES: Array<{ value: Thinking; word: string }> = [
  { value: "default", word: "Model's default" },
  { value: "on", word: "On" },
  { value: "off", word: "Off" },
];

/** What opens the season's form from the control of what a person is making: not a job, so never a choice that is kept. */
export const SEASON = "season";

/** What a person can be making: each job with what it is for, then a season, which the arc job writes from a form. */
export const MAKING_CHOICES: Array<{ value: string; label: string; about: string }> = [
  ...MAKING.map((m) => ({ value: m.job as string, label: m.label, about: m.hint })),
  { value: SEASON, label: "A season", about: "Linked arcs over a few months, from one theme. Opens a short form." },
];

/** What the control of what a person is making reads as. */
export const makingLabel = (choice: ChatChoice | undefined): string => MAKING.find((m) => m.job === (choice?.job ?? "chat"))?.label ?? MAKING[0].label;

/** The job a value of that control chooses, or undefined for the season's form. */
export const jobOf = (value: string): ChatChoice["job"] | undefined => MAKING.find((m) => m.job === value)?.job;

export interface ModelLabel {
  /** The model's id, or what to do when none is chosen. It is the part that is cut short in a narrow composer. */
  model: string;
  /** The effort beside it, when one was chosen and the provider takes one. */
  effort?: string;
  /** Both, as the control reads: "claude-sonnet-5-5 · Low". */
  text: string;
  /** Nothing is chosen yet: the control says so itself, in the colour for a problem. */
  unset: boolean;
}

/** What the model's control reads as: the model and its effort. The provider's own effort ("default") is not named. */
export function modelLabel(choice: ChatChoice | undefined, providers: ProviderLike[]): ModelLabel {
  const model = choice?.model.trim();
  if (!choice || !model) return { model: "Choose a model", text: "Choose a model", unset: true };
  const p = providers.find((x) => x.id === choice.provider);
  const effort = p && p.efforts.length > 1 && choice.effort !== "default" && p.efforts.includes(choice.effort) ? effortWord(choice.effort) : undefined;
  return { model, effort, text: effort ? `${model} · ${effort}` : model, unset: false };
}

/** The providers the model's menu offers: the ones that are set up, and the conversation's own even when it no longer is. */
export const offered = (choice: ChatChoice | undefined, providers: ProviderLike[]): ProviderLike[] => providers.filter((p) => usable(p) || p.id === choice?.provider);

/**
 * The one provider there is to choose, when only one is set up and the conversation names it or none: the menu shows
 * it as text, not as a choice. A conversation that names another (one no longer set up) still gets the choice.
 */
export function onlyProvider(choice: ChatChoice | undefined, providers: ProviderLike[]): ProviderLike | undefined {
  const all = offered(choice, providers);
  return all.length === 1 && (!choice?.provider || choice.provider === all[0].id) ? all[0] : undefined;
}

/** The choice the model's menu works on: with one provider set up and none named yet, that provider. */
export function inMenu(choice: ChatChoice | undefined, providers: ProviderLike[]): ChatChoice {
  const current = choice ?? NOTHING_CHOSEN;
  const only = onlyProvider(choice, providers);
  return only && !current.provider ? { ...current, provider: only.id } : current;
}

/** Which of the four choices the menu shows for a provider: an effort when it takes more than one, thinking when it has the switch. */
export function shown(choice: ChatChoice | undefined, providers: ProviderLike[]): { model: boolean; effort: string[]; thinking: boolean } {
  const p = providers.find((x) => x.id === choice?.provider);
  return { model: Boolean(p), effort: p && p.efforts.length > 1 ? p.efforts : [], thinking: Boolean(p?.thinking) };
}

/**
 * What stops a send and is said in a line beside the composer: a provider that is chosen and not set up. That a
 * model is still to be chosen is not said there: the model's control reads "Choose a model" itself.
 */
export function problemLine(choice: ChatChoice | undefined, providers: ProviderLike[]): string | undefined {
  const p = providers.find((x) => x.id === choice?.provider);
  return p && !usable(p) ? missing(choice, providers) : undefined;
}

/** The control's name for a screen reader: what it is, then what it reads as with the effort in full words. */
export function modelName(choice: ChatChoice | undefined, providers: ProviderLike[]): string {
  const label = modelLabel(choice, providers);
  if (label.unset || !choice) return `Model: ${label.text}`;
  const thinking = providers.find((x) => x.id === choice.provider)?.thinking && choice.thinking !== "default" ? `, ${THINKING_WORDS[choice.thinking].toLowerCase()}` : "";
  return `Model: ${label.model}${label.effort ? `, ${(EFFORT_WORDS[choice.effort] ?? choice.effort).toLowerCase()}` : ""}${thinking}`;
}
