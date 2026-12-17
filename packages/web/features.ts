/**
 * What this instance has, for the web application: one instance serves one game server through one
 * driver, and the pages show only what that server can do. Nothing here names a driver. A feature
 * is there when the tools it is made of are, or when the service was given the part that serves it.
 */

/** Every feature a page can need. The web application has the same list (apps/web/src/lib/features.ts); a test holds them together. */
export const FEATURES = ["studio", "lore", "arcs", "approvals", "tickets", "world", "news", "resources", "stories", "characters", "events", "changes", "budgets", "modes", "agents", "map", "tells", "names", "turns", "usage", "audit"] as const;
export type Feature = (typeof FEATURES)[number];

/** What a feature is read from. */
export interface Has {
  /** The names of this server's tools. */
  tools: readonly string[];
  /** The service keeps modes (roles with their tools, limits and approval policy). */
  modes?: boolean;
  /** The service keeps agents: one for each mode, each with a switch and its keys. */
  agents?: boolean;
  /** The service can read the game's maps. */
  maps?: boolean;
  /** The service keeps the change journal where the web application can read it. */
  changes?: boolean;
  /** The service has a resource report: it can read the game's database, or holds a reading from when it could. */
  resources?: boolean;
  /** The service reads the tells players send to a name in game, and keeps the names. */
  tells?: boolean;
  /** The service keeps the turns of this application's runner. */
  turns?: boolean;
}

/** The features of this instance, in the order of FEATURES. */
export function featuresOf(has: Has): Feature[] {
  const tool = (name: string) => has.tools.includes(name);
  const there: Record<Feature, boolean> = {
    // The authoring agent reads the lore and saves drafts: without both there is nothing for it to do.
    studio: tool("lore") && tool("draft"),
    lore: tool("lore"),
    arcs: tool("arc"),
    approvals: tool("approval"),
    tickets: tool("ticket"),
    world: tool("world"),
    news: tool("news"),
    // The report is read from the game's database: a server whose database is not set, or was never readable, has none.
    resources: has.resources === true && tool("resources"),
    stories: tool("story"),
    // The characters the game master has dealt with: the ones a story or a look at a character names.
    characters: tool("story") || tool("inspect"),
    events: tool("events"),
    changes: has.changes === true && tool("undo"),
    // Everything given is given by `grant`, and a budget counts what it gave.
    budgets: tool("grant"),
    modes: has.modes === true,
    agents: has.agents === true,
    map: has.maps === true,
    // Both come with the service's own intake of the game's tell inbox: a server without it has neither page.
    tells: has.tells === true,
    names: has.tells === true,
    // The runner's turns, kept by the same service that reads the tells.
    turns: has.turns === true,
    // What this application's own model calls used: the Studio's jobs (the authoring tools) or the runner's turns, whose
    // answers come from the Studio's answer job. A server with either has model calls to count (#370).
    usage: (tool("lore") && tool("draft")) || has.turns === true,
    // The owner's audit report: the tool audit, which the developer alone holds (#333).
    audit: tool("audit"),
  };
  return FEATURES.filter((f) => there[f]);
}
