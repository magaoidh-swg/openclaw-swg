// What a page tells the Writer (#481, step 2). Every page of the menu declares itself here: what it is comes from
// nav.ts (its name, its group, what it is for), and its declaration says what it may tell of what it shows now (its
// lists' filters and counts, the entry its address opens, the form it holds) and which page tools it offers. The
// page sends that with each request to the Writer, beside the form as it did before, and the Studio gives it to the
// model as what the person sees: data, never instructions (studio/page.py).
// Nothing secret is told: a fact named like a secret is dropped, anything shaped like a key is hidden, and on a page
// that can show a key or a password (`secrets`) nothing typed is told at all: only counts and choices.
// Step 3 of #481 hangs a page's tools on `tools`: the Studio will take a page tool only where the page declared it.
// No React and no import but nav.ts, so it is tested as it is (packages/web/page-context.test.ts).
import { NAV, type NavItem } from "./nav";

/** What a page may tell of what it shows now. */
export type ShownPart = "list" | "entry" | "form";

/** What a page declares of itself beside its entry in nav.ts. */
export interface PageDeclaration {
  /** What it tells of what it shows: its lists (filter, sort, counts), the entry its address names, the form it holds. */
  shows: readonly ShownPart[];
  /** What one entry is called, where the address can name one after the page's own (`/stories/<id>`). */
  entry?: string;
  /** The page tools it may offer the Writer: today the form tools of its forms. */
  tools?: readonly string[];
  /** The page can show a key or a password: nothing typed on it is told, only counts and choices. */
  secrets?: true;
}

/** The form tools of a lore entry's form (lib/form-tools.ts, lib/arc-tools.ts, lib/story-tools.ts, lib/suggest.ts). */
const LORE_TOOLS = ["set_fields", "add_phase", "change_phase", "remove_phase", "add_world_change", "change_world_change", "remove_world_change", "set_rewards", "set_arc_plan", "set_story", "suggest_field"] as const;

/**
 * Every page of the menu and every tab of Records, by its address. A page added to nav.ts without a line here fails
 * packages/web/page-context.test.ts.
 */
export const PAGES: Readonly<Record<string, PageDeclaration>> = {
  "/": { shows: ["list"] },
  "/approvals": { shows: ["list"] },
  "/tickets": { shows: ["list", "entry"], entry: "ticket" },
  "/arcs": { shows: ["list", "entry"], entry: "arc" },
  "/stories": { shows: ["list", "entry"], entry: "story" },
  "/world": { shows: ["list"] },
  "/news": { shows: ["list", "form"], tools: ["set_fields"] },
  "/resources": { shows: ["list"] },
  "/characters": { shows: ["list", "entry"], entry: "character" },
  "/author": { shows: [] },
  "/lore": { shows: ["list", "entry", "form"], entry: "lore entry", tools: LORE_TOOLS },
  "/roadmap": { shows: ["list"] },
  "/agents": { shows: ["list"] },
  "/rules": { shows: ["list"] },
  "/records": { shows: ["list"] },
  "/activity": { shows: ["list"] },
  "/tells": { shows: ["list"] },
  "/turns": { shows: ["list"] },
  "/changes": { shows: ["list"] },
  "/given": { shows: ["list"] },
  "/feedback": { shows: ["list"] },
  "/usage": { shows: ["list"] },
  "/events": { shows: ["list"] },
  "/audit": { shows: ["list"], secrets: true },
  "/settings": { shows: ["list"], secrets: true },
  "/connect": { shows: ["list"], secrets: true },
  "/words": { shows: ["list"] },
};

/** One thing a page shows now, as a part of it reports it. `typed`: what a person typed into it (a list's text filter). */
export interface Fact {
  part: ShownPart;
  /** Which one: a list's name, "entry", "form". */
  name: string;
  value: string;
  typed?: string;
}

/** What the Writer is told of the page a request comes from. The Studio's `PageState` (apps/studio/src/studio/page.py). */
export interface PageShown {
  /** The page's address, without what the address asks of its lists (that is in `shows`). */
  address: string;
  name: string;
  group: string;
  /** What the page is for: its sentence in the menu. */
  about: string;
  shows: { part: ShownPart; name: string; value: string }[];
  /** The page tools it offers on this request. */
  tools: string[];
}

// The bounds of what is told: the page cuts, and the Studio refuses more (page.py holds the same numbers).
export const ADDRESS_MAX = 200;
export const NAME_MAX = 60;
export const ABOUT_MAX = 600;
export const FACTS_MAX = 20;
export const FACT_NAME_MAX = 40;
export const FACT_VALUE_MAX = 400;
export const TOOLS_MAX = 40;

/** A fact named so holds a secret, and is never told. */
export const SECRET_NAME = /pass(word|phrase)?|secret|token|credential|cookie|api[\s_-]?key|\bkeys?\b/i;
/**
 * Shaped like a key: one of this application's own (`swgm_`, `swgr_`, `swgt_`), a provider's (`sk-`, `xai-`), or a run of
 * 20 characters and more with no space that mixes capitals, small letters and digits. Hidden wherever it is.
 */
export const KEY_SHAPED = /\b(?:swg[mrt]_|sk-|xai-)[A-Za-z0-9_\-+/=.]+|(?=[A-Za-z0-9_\-+/=.]*[A-Z])(?=[A-Za-z0-9_\-+/=.]*[a-z])(?=[A-Za-z0-9_\-+/=.]*\d)[A-Za-z0-9_\-+/=.]{20,}/g;
export const HIDDEN = "(hidden)";

/** A text with anything shaped like a key hidden. */
export const unkeyed = (text: string): string => text.replace(KEY_SHAPED, HIDDEN);

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** Every page and tab of the menu. */
export const menuPages = (): NavItem[] => NAV.flatMap((group) => group.items.flatMap((item) => [item, ...(item.tabs ?? [])]));

/** The page of the menu an address opens, its group, and what follows the page's own address (an entry's id). */
export function pageAt(pathname: string): { item: NavItem; group: string; rest: string } | undefined {
  let found: { item: NavItem; group: string; rest: string } | undefined;
  for (const group of NAV) {
    for (const item of group.items.flatMap((i) => [i, ...(i.tabs ?? [])])) {
      const rest = pathname === item.to ? "" : item.to !== "/" && pathname.startsWith(`${item.to}/`) ? pathname.slice(item.to.length + 1) : undefined;
      if (rest !== undefined && (!found || item.to.length > found.item.to.length)) found = { item, group: group.group, rest };
    }
  }
  return found;
}

/** The facts a page may tell, as told: declared parts only, nothing secret, each bounded. */
export function told(facts: readonly Fact[], declared: PageDeclaration): PageShown["shows"] {
  return facts
    .filter((fact) => declared.shows.includes(fact.part) && !SECRET_NAME.test(fact.name))
    .slice(0, FACTS_MAX)
    .map((fact) => {
      const typed = fact.typed?.trim() && !declared.secrets ? `; typed in its filter: "${fact.typed.trim()}"` : "";
      return { part: fact.part, name: cut(fact.name, FACT_NAME_MAX), value: cut(unkeyed(`${fact.value}${typed}`), FACT_VALUE_MAX) };
    });
}

/** The entry an address names, as a fact: `/stories/<id>` is the story <id>, `/lore/new` a new one. */
export function entryFact(rest: string, declared: PageDeclaration): Fact | undefined {
  const id = rest.split("/")[0] ?? "";
  if (!id || !declared.entry) return undefined;
  let named = id;
  try {
    named = decodeURIComponent(id);
  } catch {
    // an address a person typed with a broken escape: told as it is
  }
  return { part: "entry", name: "entry", value: id === "new" ? `a new ${declared.entry}` : `the ${declared.entry} ${named}` };
}

/** The form a page holds, as a fact. Its fields go with the request as `form`, as before. */
export function formFact(form: { kind: string; entry?: string } | undefined): Fact | undefined {
  if (!form) return undefined;
  const what = form.kind === "news" ? "a headline of the news" : form.entry ? `the lore entry ${form.entry}, of kind ${form.kind}` : `a new lore entry of kind ${form.kind}`;
  return { part: "form", name: "form", value: `a form is open: ${what}` };
}

/**
 * What a request tells the Writer of the page it comes from: undefined for an address that is not a page of the menu.
 * `facts`: what the page's parts report now (its lists). `offered`: the page tools the open form lends.
 */
export function pageOf(pathname: string, facts: readonly Fact[], form?: { kind: string; entry?: string }, offered: readonly string[] = []): PageShown | undefined {
  const at = pageAt(pathname);
  const declared = at ? PAGES[at.item.to] : undefined;
  if (!at || !declared) return undefined;
  const own = [entryFact(at.rest, declared), formFact(form)].filter((f): f is Fact => f !== undefined);
  const tools = offered.filter((name) => declared.tools?.includes(name)).slice(0, TOOLS_MAX);
  return {
    address: cut(unkeyed(pathname), ADDRESS_MAX),
    name: cut(at.item.label, NAME_MAX),
    group: cut(at.group, NAME_MAX),
    about: cut(at.item.about, ABOUT_MAX),
    shows: told([...own, ...facts], declared),
    tools,
  };
}

/** A list as a fact: what it shows of how many, how it is filtered and sorted. `filters`: each chosen select, in words. */
export function listFact(name: string, view: { from: number; to: number; matched: number; total: number; page: number; pages: number }, filters: readonly { label: string; word: string }[], sort: string | undefined, typed: string): Fact {
  const range = view.total === 0 ? "no rows at all" : view.matched === 0 ? `nothing matches (${view.total} in all)` : `rows ${view.from}–${view.to} of ${view.matched}${view.matched < view.total ? ` (${view.total} in all)` : ""}, page ${view.page} of ${view.pages}`;
  const chosen = filters.length ? `; filtered by ${filters.map((f) => `${f.label} = ${f.word}`).join(", ")}` : "";
  const sorted = sort ? `; sorted by ${sort}` : "";
  return { part: "list", name, value: `${range}${chosen}${sorted}`, ...(typed.trim() ? { typed } : {}) };
}
