// What this server has, and which pages that leaves. One instance of the application serves one
// game server, and the service says what that server can do (`/api/tools`: the driver's name and a
// list of features). No imports, so it is tested as it is (packages/web/features.test.ts).

/** Every feature a page can need: the list the service answers from (packages/web/features.ts). */
export const FEATURES = ["studio", "lore", "arcs", "approvals", "tickets", "world", "news", "resources", "stories", "characters", "events", "changes", "budgets", "modes", "agents", "map", "tells", "names", "turns", "usage", "audit"] as const;
export type Feature = (typeof FEATURES)[number];

/** What a feature is called in a sentence: "This server does not have <words>." */
export const FEATURE_WORDS: Record<Feature, string> = {
  studio: "the Studio",
  lore: "lore",
  arcs: "arcs",
  approvals: "approvals",
  tickets: "support tickets",
  world: "changes to the world",
  news: "news",
  resources: "a resource report",
  stories: "stories in play",
  characters: "a record of characters",
  events: "a game log",
  changes: "a journal of changes the application can read",
  budgets: "a record of what was given",
  modes: "modes",
  agents: "agents of its own, one for each mode",
  map: "maps of the planets",
  tells: "a record of the tells players send",
  names: "names players can tell",
  turns: "a record of the turns this application's agents ran",
  usage: "a record of what this application's models used",
  audit: "an audit report",
};

/** What the service said about this server. `features` undefined: it did not say (an older service), and nothing is hidden. */
export interface ServerHas {
  driver?: string;
  features?: readonly string[];
}

/** Does this server have what a page or a section needs? Something that needs nothing is always there. */
export function has(server: ServerHas | undefined, needs: Feature | undefined): boolean {
  if (needs === undefined) return true;
  // Not known yet: nothing that needs a feature is shown until the service has answered.
  if (server === undefined) return false;
  return server.features === undefined || server.features.includes(needs);
}

interface Group<Item> {
  group: string;
  items: Item[];
}

/** The navigation for this server: the pages it has, and no group that is left empty. */
export function navFor<Item extends { needs?: Feature }, G extends Group<Item>>(nav: readonly G[], server: ServerHas | undefined): G[] {
  return nav.map((g) => ({ ...g, items: g.items.filter((item) => has(server, item.needs)) })).filter((g) => g.items.length > 0);
}

/** The feature the page at an address needs: that of the navigation's entry it belongs to (`/arcs/some-arc` belongs to `/arcs`). */
export function needOf<Item extends { to: string; needs?: Feature; tabs?: ReadonlyArray<{ to: string; needs?: Feature }> }>(nav: ReadonlyArray<Group<Item>>, path: string): Feature | undefined {
  // a page that is a tab of another (Records) has its own address and its own need
  const items = nav
    .flatMap((g) => g.items.flatMap((item): Array<{ to: string; needs?: Feature }> => [item, ...(item.tabs ?? [])]))
    .filter((item) => (item.to === "/" ? path === "/" : path === item.to || path.startsWith(`${item.to}/`)));
  return items.sort((a, b) => b.to.length - a.to.length)[0]?.needs;
}

/** What a page says when it is opened by its address on a server that does not have it. */
export function missingText(needs: Feature, server: ServerHas | undefined): string {
  // The report needs more than its tool: a database the service can read.
  if (needs === "resources") return `This server does not have ${FEATURE_WORDS[needs]}: the game's database is not set in the service's settings, or it has never been readable.`;
  // Model use is there wherever a model is called: name the two things that call one (#370).
  if (needs === "usage") return `This server does not have ${FEATURE_WORDS[needs]}: no agent of this application answers players in game here (the service does not read the game's tells), and there is no writing in the Studio.`;
  return `This server does not have ${FEATURE_WORDS[needs]}${server?.driver ? ": this application has no tools for it on this kind of game server" : ""}.`;
}

/** How the Tools page groups the tools, in this order. */
export const TOOL_GROUPS = ["Tell a story", "See the server", "Look things up", "Everything else"] as const;
const GROUPED: Record<string, (typeof TOOL_GROUPS)[number]> = {};
for (const name of ["story", "chronicle", "scene", "actor", "scene_events", "narrate", "situation", "lore", "draft"]) GROUPED[name] = "Tell a story";
for (const name of ["status", "online", "logs", "console", "sql", "events", "activity", "journal"]) GROUPED[name] = "See the server";
for (const name of ["catalog", "find", "read", "guide"]) GROUPED[name] = "Look things up";

/** The group a tool is listed under: by its whole name. */
export const toolGroup = (name: string): (typeof TOOL_GROUPS)[number] => GROUPED[name] ?? "Everything else";
