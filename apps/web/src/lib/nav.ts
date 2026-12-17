// The pages of the application and what each needs of the server. Only a relative, type-only
// import, so the rule that hides a page is tested as it is (packages/web/features.test.ts).
import type { Feature } from "./features";

/**
 * The pages, grouped by what they are for. `needs`: the feature a page is for. A server that does
 * not have it (its driver has no tools for it) does not show the page; a page that needs nothing is
 * on every server.
 */
export const NAV: Array<{ group: string; about: string; items: Array<{ to: string; label: string; about: string; needs?: Feature }> }> = [
  {
    group: "Write",
    about: "What is written for this server's world, by you and by the authoring AI.",
    items: [
      { to: "/author", needs: "studio", label: "Studio", about: "Tell the authoring AI what you want written. It saves drafts for you to approve." },
      { to: "/lore", needs: "lore", label: "Lore", about: "Everything written about this server's world: its setting, characters, places, stories and arcs. Not a record of what happened." },
      { to: "/arcs", needs: "arcs", label: "Arcs", about: "Stories for many players at once, in phases. Start one, watch it, steer it." },
      { to: "/roadmap", needs: "arcs", label: "Roadmap", about: "The arcs of a year: what ran, what runs, what is on the roadmap and what follows what. Put a chain on it, change the dates, archive the year." },
    ],
  },
  {
    group: "In the game",
    about: "What is in the game now, and who is playing what.",
    items: [
      { to: "/", label: "Now", about: "Who is online, which stories are open, what just happened." },
      { to: "/approvals", needs: "approvals", label: "Approvals", about: "What an agent asked for that waits for a person: approve it and it runs, refuse it and it never does." },
      { to: "/tickets", needs: "tickets", label: "Tickets", about: "Players' problems, each from the first message to \"is it fixed?\": what was checked, the fix that was proposed, who approved it, what was done." },
      { to: "/world", needs: "world", label: "World", about: "What the game master has put into the world for everyone: characters, objects, pushes on the war. And which zones of the game are up, with what waits for each." },
      { to: "/news", needs: "news", label: "News", about: "What the server's NewsNet says: each planet's edition, every headline and where it came from. Write, change or remove one." },
      { to: "/resources", needs: "resources", label: "Resources", about: "What the ground and the market hold, planet by planet: the live resource types with their days left, harvester counts and asking prices. Read from the game's database; nobody is named." },
      { to: "/stories", needs: "stories", label: "Stories in play", about: "One character's story as it is being played: the plan for them and what has happened so far." },
      { to: "/characters", needs: "characters", label: "Characters", about: "The players' characters the game master has dealt with." },
    ],
  },
  {
    group: "Records",
    about: "Who did what, for looking back. Nothing here is written by a person.",
    items: [
      { to: "/activity", label: "Agent activity", about: "Every tool call an AI agent or an operator made, with what was asked and what came back." },
      { to: "/events", needs: "events", label: "Game log", about: "What the game server reported: logins, finished quests, what a scene's characters heard." },
      { to: "/tells", needs: "tells", label: "Tells", about: "Every tell a player sent to one of this server's names: who sent it, which name it went to, or why it was refused." },
      { to: "/turns", needs: "turns", label: "Turns", about: "Every answer this application's own agent gave to a player: who asked, how it ended, what it used and the tool calls it made. Stop one that runs." },
      { to: "/changes", needs: "changes", label: "Changes", about: "What the game master changed in the game, with undo where there is one." },
      { to: "/feedback", needs: "approvals", label: "Feedback", about: "What people said about finished work: tickets, stories, calls agents made, the Studio's replies, each with a copy of what it was about." },
      { to: "/given", needs: "budgets", label: "Given", about: "Everything the game master gave or promised: by day, by agent and by character, with the budgets and what is left of each." },
      { to: "/audit", needs: "audit", label: "Audit", about: "For the owner alone, behind the password every time: what was given and changed and by whom, the team's characters by account and their bazaar listings, and what the game itself does not record." },
      { to: "/usage", needs: "studio", label: "Model use", about: "What this application's own model calls used in the last 7 or 30 days: by job and by model, with tokens, failures and an estimated cost." },
    ],
  },
  {
    group: "Setup",
    about: "How this application is set up.",
    items: [
      { to: "/rules", needs: "modes", label: "Rules", about: "What this server allows at all, for everyone: Official, Relaxed or Custom, and each switch with what it does and what a person sees when it refuses." },
      { to: "/modes", needs: "modes", label: "Modes", about: "What each kind of agent may do: its tools, its limits, what waits for your approval, and who it may act on." },
      { to: "/agents", needs: "agents", label: "Agents", about: "This server's agents, one for each mode: switch one off or on, see when each was last used." },
      { to: "/connect", needs: "agents", label: "Connect a coding agent", about: "Keys for a coding agent or a test runner you run, to use the game master in automated tests: a Tester key changes the test characters only, a Developer key opens everything." },
      { to: "/names", needs: "names", label: "Names", about: "The names players can tell in game: the mode each is bound to, who may use it, and whether it is switched on." },
      { to: "/tools", label: "Tools", about: "Everything an agent can do on this server. Any of it can be run from here." },
      { to: "/memory", needs: "studio", label: "Memory", about: "What this server has learned about how its agents and its names should work, one line each, given to the next run or turn: write, retire, restore. And what its names remember about each player: notes to read, change and delete." },
      { to: "/prompts", needs: "studio", label: "Prompts", about: "The text each name answered here and each of the Studio's jobs works from, in versions: edit, compare, make one live, go back." },
      { to: "/settings", label: "Settings", about: "Which AI model does which job, the keys for them, and whether arcs start by their schedules." },
      { to: "/words", label: "What the words mean", about: "This application's words, each explained with an example." },
    ],
  },
];
