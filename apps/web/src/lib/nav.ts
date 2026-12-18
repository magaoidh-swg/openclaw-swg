// The pages of the application and what each needs of the server. Only a relative, type-only
// import, so the rule that hides a page is tested as it is (packages/web/features.test.ts).
import type { Feature } from "./features";
import type { WebAccess } from "./access";

/** What the audit report holds, in the menu's words. */
const AUDIT_HOLDS = "what was given and changed and by whom, the team's characters by account and their bazaar listings, and what the game itself does not record";

/** One page of the navigation. `tabs`: the pages it holds as tabs (Records), each with its own address. */
export interface NavItem {
  to: string;
  label: string;
  about: string;
  needs?: Feature;
  tabs?: NavItem[];
}

/**
 * The tabs of Records (#329): who did what, for looking back. Each keeps its own address, which opens
 * Records at that tab. Nothing here is written by a person.
 */
export const RECORDS: NavItem[] = [
  { to: "/activity", label: "Activity", about: "Every tool call, by an agent, a program with a key or a person here, with what was asked and what came back." },
  { to: "/tells", needs: "tells", label: "Tells", about: "Every tell a player sent to one of this server's names: who sent it, which name it went to, or why it was refused." },
  { to: "/turns", needs: "turns", label: "Turns", about: "Every answer this application's own agent gave to a player: who asked, how it ended, what it used and the tool calls it made. Stop one that runs." },
  { to: "/changes", needs: "changes", label: "Changes", about: "What the game master changed in the game, with undo where there is one." },
  { to: "/given", needs: "budgets", label: "Given", about: "Everything the game master gave or promised: by day, by agent and by character, with the budgets and what is left of each." },
  { to: "/feedback", needs: "approvals", label: "Feedback", about: "What people said about finished work: calls agents made and their turns, and where this server has them tickets, stories and the Studio's replies, each with a copy of what it was about. Where this server has the Studio, Review feedback turns it into lessons and prompt versions for you to approve." },
  { to: "/usage", needs: "usage", label: "Model use", about: "What this application's own model calls used in the last 7 or 30 days: by job, by agent and by model, with tokens, failures and an estimated cost." },
  { to: "/events", needs: "events", label: "Game log", about: "What the game server reported: logins, finished quests, what a scene's characters heard." },
  { to: "/audit", needs: "audit", label: "Audit", about: `For the owner alone: ${AUDIT_HOLDS}.` },
];

/**
 * The pages, grouped by what a person came to do (#329). `needs`: the feature a page is for. A server
 * that does not have it (its driver has no tools for it) does not show the page; a page that needs
 * nothing is on every server.
 */
export const NAV: Array<{ group: string; about: string; items: NavItem[] }> = [
  {
    group: "Home",
    about: "What happens now, and what waits for you.",
    items: [
      { to: "/", label: "Home", about: "What happens now on this server, what waits for you, and any warning." },
      { to: "/approvals", needs: "approvals", label: "Approvals", about: "What an agent asked for that waits for a person: approve it and it runs, refuse it and it never does." },
      { to: "/tickets", needs: "tickets", label: "Tickets", about: "Players' problems, each from the first message to \"is it fixed?\": what was checked, the fix that was proposed, who approved it, what was done." },
    ],
  },
  {
    group: "In the game",
    about: "What is in the game now, and who is playing what.",
    items: [
      { to: "/arcs", needs: "arcs", label: "Arcs", about: "What is true of the world for many players at once, in phases: each phase places things for everyone and agents write each character's part inside it. No quest goes into a journal by itself." },
      { to: "/stories", needs: "stories", label: "Stories", about: "Stories being played, one character each: the plan for that character and what has happened so far." },
      { to: "/world", needs: "world", label: "World", about: "What the game master has put into the world for everyone: characters, objects, pushes on the war. And which zones of the game are up, with what waits for each." },
      { to: "/news", needs: "news", label: "News", about: "What the server's NewsNet says: each planet's edition, every headline and where it came from. Write, change or remove one." },
      { to: "/resources", needs: "resources", label: "Resources", about: "What the ground and the market hold, planet by planet: the live resource types with their days left, harvester counts and asking prices. Read from the game's database; nobody is named." },
      { to: "/characters", needs: "characters", label: "Characters", about: "The players' characters the game master has dealt with, and the notes its agents keep about each." },
    ],
  },
  {
    group: "Write",
    about: "What is written for this server's world, by you and by the Writer.",
    items: [
      { to: "/author", needs: "studio", label: "Studio", about: "Tell the Writer what you want written. It saves drafts for you to approve." },
      { to: "/lore", needs: "lore", label: "Lore", about: "Lore entries for this server: its setting, characters, places, events, stories and arcs. They power quests and events through the game's own systems." },
      { to: "/roadmap", needs: "arcs", label: "Roadmap", about: "The arcs of a year: what ran, what runs, what is on the roadmap and what follows what. Put a chain on it, change the dates, archive the year." },
    ],
  },
  {
    group: "Team",
    about: "Who works on this server, and what the server allows at all.",
    items: [
      { to: "/agents", needs: "agents", label: "In-game agents", about: "The agents players reach in game by a tell (/tell gm, /tell support), a tab each: switch one on or off, its names in game, what it may do, its limits, its model, its prompts and lessons." },
      { to: "/agents/external", needs: "agents", label: "External agents", about: "The agents that work outside the game, a tab each: the Writer in the Studio. Coding agents and test runners connect with a key on Connect a coding agent." },
      { to: "/rules", needs: "modes", label: "Rules", about: "What this server allows, for everyone: a profile (Official, Relaxed, Developer or Custom), each switch, and the test list." },
    ],
  },
  {
    group: "Records",
    about: "Who did what, for looking back. Records are written as things happen; nobody edits them.",
    items: [{ to: "/records", label: "Records", about: "Who did what, for looking back, a tab each: activity, tells, turns, changes, given, feedback, model use, the game log and the audit.", tabs: RECORDS }],
  },
  {
    group: "Setup",
    about: "How this application is set up.",
    items: [
      { to: "/settings", label: "Settings", about: "Which AI model does which job, the keys for them, the switches this server has, and the first-run setup." },
      { to: "/connect", needs: "agents", label: "Connect a coding agent", about: "Keys for a coding agent or a test runner you run, to use the game master in automated tests: a Tester key changes the test characters only, a Developer key opens everything. Every tool is listed under it." },
      { to: "/words", label: "Glossary", about: "This application's words, each explained with an example." },
    ],
  },
];

/** What a tab of Records is called in the sentence that lists them. */
const TAB_WORDS: Readonly<Record<string, string>> = {
  "/activity": "activity",
  "/tells": "tells",
  "/turns": "turns",
  "/changes": "changes",
  "/given": "given",
  "/feedback": "feedback",
  "/usage": "model use",
  "/events": "the game log",
  "/audit": "the audit",
};

/** "a, b and c". */
const listed = (words: readonly string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : (words[0] ?? ""));

/**
 * The sentence of a page in the menu and in the Glossary, for this server (#388): a page that lists what it
 * holds names only what this server has. `there`: whether the server has a feature (`has` in features.ts). `tester`:
 * whether a Tester key can be made here (the qa mode, with its test list); undefined while that is not known, and then
 * nothing is left out. Derived from what the instance has, never from its driver's name.
 */
/**
 * The Audit tab's line for how this web application is reached (#417): behind a password it is asked for every time,
 * declared private it is shown, open it is never shown here. Before the service has said, the line says none of them.
 */
export function auditAbout(access: WebAccess): string {
  if (access === "password") return `For the owner alone, behind the password every time: ${AUDIT_HOLDS}.`;
  if (access === "private") return `For the owner alone, shown here because this web application is declared private: ${AUDIT_HOLDS}.`;
  return `For the owner alone, and never shown here: this web application has no password, so the owner reads it with the Developer key (the tool audit). It holds ${AUDIT_HOLDS}.`;
}

export function aboutFor(item: NavItem, there: (needs: Feature | undefined) => boolean, tester: boolean | undefined, access?: WebAccess): string {
  if (item.to === "/audit" && access) return auditAbout(access);
  if (item.to === "/records") {
    const tabs = (item.tabs ?? []).filter((t) => there(t.needs)).map((t) => TAB_WORDS[t.to] ?? t.label.toLowerCase());
    return tabs.length ? `Who did what, for looking back, a tab each: ${listed(tabs)}.` : item.about;
  }
  if (tester !== false) return item.about;
  if (item.to === "/connect") return "Keys for a coding agent or a test runner you run, to use the game master in automated tests: a Developer key opens everything. Every tool is listed under it.";
  if (item.to === "/rules") return "What this server allows, for everyone: a profile (Official, Relaxed, Developer or Custom) and each switch.";
  return item.about;
}

/** The address of the Agents page (`AGENTS_PAGE` in team.ts; this file imports nothing of the application's but types). */
const AGENTS = "/agents";

/**
 * Where an old address opens now (#329, #425): a page that became a part of another, or that has another address.
 * Undefined for every other address.
 */
export function movedTo(path: string, hash: string): string | undefined {
  const anchor = decodeURIComponent(hash.replace(/^#/, ""));
  if (path === "/records") return "/activity";
  // the Agents page was at /team: the same agent, the same name
  if (path === "/team") return `${AGENTS}${hash && hash !== "#" ? (hash.startsWith("#") ? hash : `#${hash}`) : ""}`;
  if (path === "/memory") return AGENTS;
  if (path === "/prompts") {
    // a name's prompt card was #name-<name>; a Studio job's was #<job>
    if (anchor.startsWith("name-")) return `${AGENTS}#${anchor}`;
    if (anchor === "review") return "/feedback";
    if (["chat", "story", "arc"].includes(anchor)) return `${AGENTS}/external#author`;
    return AGENTS;
  }
  return undefined;
}
