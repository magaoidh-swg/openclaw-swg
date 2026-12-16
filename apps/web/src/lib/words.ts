// What the words in this application mean, in one place: the navigation, the kinds of canon entry, and the
// page that explains them all use it.
import type { ContentKind } from "@/lib/api";

/** The pages, grouped by what they are for. */
export const NAV: Array<{ group: string; about: string; items: Array<{ to: string; label: string; about: string }> }> = [
  {
    group: "Write",
    about: "What is written for this server's world, by you and by the authoring AI.",
    items: [
      { to: "/author", label: "Studio", about: "Tell the authoring AI what you want written. It saves drafts for you to approve." },
      { to: "/canon", label: "Canon", about: "Everything written about this server's world: its setting, characters, places, stories and arcs. Not a record of what happened." },
      { to: "/arcs", label: "Arcs", about: "Stories for many players at once, in phases. Start one, watch it, steer it." },
    ],
  },
  {
    group: "In the game",
    about: "What is in the game now, and who is playing what.",
    items: [
      { to: "/", label: "Now", about: "Who is online, which stories are open, what just happened." },
      { to: "/approvals", label: "Approvals", about: "What an agent asked for that waits for a person: approve it and it runs, refuse it and it never does." },
      { to: "/tickets", label: "Tickets", about: "Players' problems, each from the first message to \"is it fixed?\": what was checked, the fix that was proposed, who approved it, what was done." },
      { to: "/world", label: "World", about: "What the game master has put into the world for everyone: characters, objects, pushes on the war." },
      { to: "/news", label: "News", about: "What the server's NewsNet says: each planet's edition, every headline and where it came from. Write, change or remove one." },
      { to: "/stories", label: "Stories in play", about: "One character's story as it is being played: the plan for them and what has happened so far." },
      { to: "/characters", label: "Characters", about: "The players' characters the game master has dealt with." },
    ],
  },
  {
    group: "Records",
    about: "Who did what, for looking back. Nothing here is written by a person.",
    items: [
      { to: "/activity", label: "Agent activity", about: "Every tool call an AI agent or an operator made, with what was asked and what came back." },
      { to: "/events", label: "Game log", about: "What the game server reported: logins, finished quests, what a scene's characters heard." },
      { to: "/changes", label: "Changes", about: "What the game master changed in the game, with undo where there is one." },
      { to: "/given", label: "Given", about: "Everything the game master gave or promised: by day, by agent and by character, with the budgets and what is left of each." },
      { to: "/usage", label: "Model use", about: "What this application's own model calls used in the last 7 or 30 days: by job and by model, with tokens, failures and an estimated cost." },
    ],
  },
  {
    group: "Setup",
    about: "How this application is set up.",
    items: [
      { to: "/modes", label: "Modes", about: "What each kind of agent may do: its tools, its limits, what waits for your approval, and who it may act on." },
      { to: "/agents", label: "Agents", about: "Who holds a token: add an agent and see its token once, see when each was last used, withdraw one." },
      { to: "/tools", label: "Tools", about: "Everything an agent can do on this server. Any of it can be run from here." },
      { to: "/settings", label: "Settings", about: "Which AI model does which job, and the keys for them." },
      { to: "/words", label: "What the words mean", about: "This application's words, each explained with an example." },
    ],
  },
];

/** The planets a headline can be news on, as the game names them. */
export const NEWS_PLANETS = ["tatooine", "naboo", "corellia", "rori", "talus", "dantooine", "lok", "yavin4", "endor", "dathomir", "kashyyyk_main", "mustafar"];

/** A planet's name for people: "Yavin 4", "Kashyyyk"; "Everywhere" for none. */
export function planetLabel(planet: string): string {
  if (!planet) return "Everywhere";
  const name = planet.replace(/_main$/, "").replace(/_/g, " ").replace(/([a-z])([0-9])/g, "$1 $2");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Each kind of canon entry: what to call it, what it is, an example, and what is done with it. */
export const KINDS: Record<ContentKind, { label: string; what: string; example: string; use: string }> = {
  setting: {
    label: "setting",
    what: "What is always true of this server's world.",
    example: "The Empire holds Naboo. Credits are scarce in the Outer Rim. Jedi are a rumour.",
    use: "Every agent reads it before it writes or stages anything.",
  },
  theme: {
    label: "theme",
    what: "A mood or a subject that colours every story for a while.",
    example: "The Spice Shortage: prices climb, and smugglers grow bold.",
    use: "While it is switched on, agents work it into what they stage.",
  },
  event: {
    label: "server event",
    what: "Something that happens to the whole server on set dates.",
    example: "The Boonta Eve races, from the 12th to the 14th.",
    use: "Agents are told about it from two weeks before it starts until it ends.",
  },
  cast: {
    label: "character",
    what: "A recurring character of yours, played by the game master: who they are, how they talk, what they want and know.",
    example: "Vess Tarkin, a nervous moisture farmer who owes a smuggler money.",
    use: "Agents play them in scenes. One can be put into a town, where it can answer players by itself (World).",
  },
  place: {
    label: "place",
    what: "A named spot, with its planet and coordinates.",
    example: "The old well outside Anchorhead, on Tatooine.",
    use: "Stories, scenes and quests are set there by name.",
  },
  story: {
    label: "playable story",
    what: "A complete story for one character: quests made of steps (a message, a journey, a hunt, a thing to find, a scene with every line).",
    example: "What Pell Owes: a farmer's call, an ambush at the well, a strongbox, a debt paid.",
    use: "Once approved, you start it for a character and the server runs it. It then shows under Stories in play.",
  },
  story_template: {
    label: "story template",
    what: "The shape of a story with the names left open: the hook, the journey, the turn, the endings.",
    example: "A debt comes due: someone owes, someone collects, and the player chooses a side.",
    use: "An agent fills it in for the character in front of it.",
  },
  scene_template: {
    label: "scene template",
    what: "A cast, their lines and reactions and a kind of place, ready to be staged anywhere.",
    example: "A cantina shakedown: two thugs, a frightened barkeep.",
    use: "An agent stages it where the player is.",
  },
  chronicle_template: {
    label: "quest template",
    what: "A quest's tasks with the places and targets left open.",
    example: "Scout, strike, report: go to a camp, defeat its guards, call it in.",
    use: "An agent writes a quest from it into a character's journal.",
  },
  arc: {
    label: "arc",
    what: "A story for many players at once, in phases, over days or weeks. For everyone on the server, or for those it names.",
    example: "The Smuggler War: rumours, raids, the paymaster, the aftermath.",
    use: "Once approved, you start it on the Arcs page. Agents stage each player's part inside the phase that is running.",
  },
};

/** The other words, grouped. */
export const WORDS: Array<{ group: string; words: Array<{ word: string; means: string }> }> = [
  {
    group: "Who does what",
    words: [
      { word: "Game master", means: "The AI that runs things in the game for players: it answers their messages, stages scenes and writes quests. It works through this application's tools." },
      {
        word: "Agent",
        means:
          "One AI with a job and a set of tools. The in-game game master is an agent. So is the authoring AI in the Studio. On the Agents page an agent is also a record: a name, such as Holocron for players, one mode, and a token of its own. The activity log, the approvals and the budgets then name that agent, so two agents in one mode are two lines, not one.",
      },
      {
        word: "Token",
        means:
          "The secret an agent connects with. It is made on the Agents page and shown once: the server keeps only a hash of it, so nobody can read it back, not even here. Example: you add the agent Holocron for players in the support mode, copy its token into that agent's MCP client configuration, and close the box. If the token is lost or leaked, withdraw it and add the agent again.",
      },
      {
        word: "Withdraw",
        means:
          "Take an agent's token away. Its next request is refused, and no other agent is touched. The agent stays in the list, so the log still says who made its old calls. What it asked for and still waits on the Approvals page stays there, marked as from a withdrawn agent, and can only be refused.",
      },
      {
        word: "Set in the server's configuration",
        means:
          "A token given to the service as an environment variable when it starts, such as SWG_MCP_TOKEN. It still works, it names a mode and no agent, and the Agents page cannot withdraw it: remove the variable and restart the service instead.",
      },
      { word: "Operator", means: "You: a person using this web application. What you do here goes through the same tools as an agent's work, and is recorded the same way." },
      { word: "Owner", means: "The person who runs the server. Nothing an agent is told, by a player or by anyone, counts as the owner's yes: a risky action waits for an approval instead." },
      {
        word: "Approval",
        means:
          "A risky action an agent asked for, kept until a person decides: a grant of five million credits, a broadcast to the whole galaxy, starting an arc, a change to a protected character. The agent is told its number and that it must wait. On the Approvals page you approve it (it runs at once, with exactly the arguments shown) or refuse it (it never runs). One that nobody decides expires after a day. What you do yourself in this application does not wait: you are the person.",
      },
      {
        word: "Mode",
        means:
          "What one kind of agent may do, as four things the service enforces: its tools, its limits, what of its calls waits for a person, and who it may act on. There are six. Developer: everything, for the owner alone. QA: reads everything and changes only the test characters. Support: works a player's problem as a ticket: it reads their state and proposes a fix, such as restoring a quest step, as a plan that waits for you; it can never give credits. Game master: stories, quests and scenes for every player. Author: drafts only. Narrator: words only. A player's message must never reach an agent in developer mode.",
      },
      {
        word: "Ticket",
        means:
          "A player's problem, kept from their first message to their answer to \"is it fixed?\". The support agent opens it with the player's own words, records what it found by reading the game, and writes the fix as a plan: the exact tool calls. The plan waits for you as one approval. Once you approve it, the agent makes those calls and no others, asks the player whether it is fixed, and closes the ticket with a summary. Example: kira says she lost a quest's datapad. The agent reads her quest and her inventory, proposes to give the datapad back once, you approve, she answers yes, and the ticket is closed as fixed. A ticket ends as fixed, not a fault, cannot fix, or no answer.",
      },
      { word: "Plan", means: "The fix a ticket proposes, as the exact tool calls in order. You approve or refuse it as a whole, on the Approvals page or on the ticket's page. A plan that holds something the support mode may never do, such as credits, is refused when it is written and never reaches you." },
      { word: "Role", means: "The same thing as a mode, as the log names it: developer, qa, support, gamemaster, author, narrator. An agent holds one token, the token carries one role, and the agent is never told about tools outside it." },
      { word: "Approval policy", means: "What of a mode's calls waits for a person: nothing, the risky ones, or every change. Chosen for each mode on the Modes page, and used from the next call on." },
      { word: "Test character", means: "A character the QA mode may change, such as one made for trying a new quest. The list is on the Modes page. A change to anyone else is refused, not kept for approval, and a protected character cannot be on it." },
    ],
  },
  {
    group: "What is written",
    words: [
      { word: "Canon", means: "Everything written about this server's world and approved by a person: what is true, who lives there, and the stories and arcs to play. It is the script, not the record of what happened: that is under Records." },
      { word: "Kind", means: "What sort of thing a canon entry is. There are ten, listed below." },
      { word: "Draft, approved, active, ended, archived", means: "The state of a canon entry. A draft is seen by nobody but you. Agents see what is approved. Active means switched on now (a theme, a running arc). Ended and archived are kept and no longer used." },
      { word: "Phase", means: "One part of an arc. One phase runs at a time. It says what is true while it runs, and ends after its days, at its count, or when someone advances it." },
      { word: "Count", means: "What a phase counts toward its end, such as raiders defeated by anyone." },
      { word: "Step", means: "One objective of a playable story's quest: a message, a journey, a hunt, a thing to find, or a scene." },
    ],
  },
  {
    group: "What is played",
    words: [
      { word: "Story in play", means: "One character's story as it happens: the game master's plan for them (the brief) and a timeline of notes, tool calls and what the game reported. One begins when you start a playable story for a character, or when an agent begins one for a player." },
      { word: "Scene", means: "A handful of characters the game master puts in front of a player and speaks through, live. It is gone when it is over." },
      { word: "Quest", means: "A quest in the player's journal, written by the game master with the game's own Chronicles system. The game runs it and counts its tasks." },
      { word: "World change", means: "Something put into the world for everyone, not for one player: a character in a town, a camp, a tent, a push on the war. It is put back after a restart, and taken out when its phase ends." },
      { word: "A character that listens, or answers", means: "A character put into the world can be voiced. One that listens wakes the game master, who answers through it. One that answers speaks for itself: a fast model says one line back." },
      { word: "What a character knows", means: "Short facts a character that answers by itself is given: the rows under What it knows of its entry in the canon, or the lines after the first of a world change's description. It is told that it knows nothing else of the world, and asked for more it says so. For example: The well went dry nine days ago." },
      { word: "Six questions", means: "What Try it does for the job A character answering a player on the Settings page. A made-up character with five facts is asked six questions, three it can answer and three it cannot. A reply passes when it gives the fact, or says it does not know without making up a name, a number or a place." },
      { word: "Ledger", means: "Who took part in each phase of an arc. Everyone in it is paid the phase's rewards when the phase ends." },
      { word: "Payout", means: "A phase's rewards for one character. A character who is offline is paid at their next login. A payout that would take the arc over its budget is not paid, and the arc's log says so." },
      {
        word: "Budget",
        means:
          "The most the game master may give, counted over time: for one character in a day, for one agent in a day (an agent with a token of its own is counted by itself), and for one arc from start to end. Example: with 100,000 for a character's day, an agent that has given kira 95,000 today and asks for 9,000 more is not refused and not obeyed: the call waits on the Approvals page, saying \"this would bring kira to 104,000 of 100,000 credits today\". What you give yourself in this application runs and is counted.",
      },
      {
        word: "Credits' worth",
        means: "What a budget counts. Credits count as they are, 10 experience as 1, an object as 1,000, a skill as 5,000, a buff as 100. Example: 500 credits and one stimpack are worth 1,500.",
      },
      {
        word: "Reward table",
        means:
          "The most one quest should pay a character of a level, from the game's own tables: in credits, what three missions from a terminal pay at that level; in experience, what one of the game's quests pays. Example: at level 34 that is 10,137 credits and 14,850 experience. A reward above it waits for an approval.",
      },
      { word: "Promised", means: "The reward of a quest that is in a character's journal and not finished yet. It counts against the budgets from the moment the quest is written, and is dropped if the quest is abandoned." },
      { word: "Headline", means: "One or two sentences of news about what happened in an arc or a story, for one planet or for everywhere. For example: The raiders at the river mouth are beaten. Kira and Tobin took part. It is news for seven days unless you say otherwise." },
      { word: "Edition", means: "What a player on one planet reads: the newest six headlines for that planet and for everywhere. Characters that answer know it, agents read it, and a NewsNet terminal in a starport shows it." },
    ],
  },
  {
    group: "Records",
    words: [
      { word: "Agent activity", means: "Every tool call, with who made it (the agent by name, its mode, and what its client calls itself), what was asked and what came back. Written by this application, never by a person." },
      {
        word: "Model use",
        means:
          "What the application's own model calls used: each run of a job in the Studio and each line a character says by itself, with the model, the tokens in and out, the time and whether it worked. Never what was asked or answered. Example: 12 runs of Writing a story on claude-opus-5-5, 1.2 million tokens in, about $6.10.",
      },
      {
        word: "Tokens in, tokens out",
        means: "How a model's work is counted and billed: the pieces of text it was sent (in) and the pieces it wrote (out). A token is a word or a piece of one. Not the same thing as an agent's token, which is a secret.",
      },
      {
        word: "Estimated cost",
        means:
          "Tokens times the price in a list this application carries, with the day the list was written. It is an estimate: the provider's bill is the truth. A model that is not in the list shows as unknown, never as a guess, and a model on your own machine costs nothing per token.",
      },
      { word: "Game log", means: "What the game server reported: a login, a finished quest, what a scene's character heard. Not the same as a server event, which is something you plan and write in the canon." },
      { word: "Changes", means: "The things the game master changed in the game: scenes cast, quests written, items granted. Many can be undone." },
      { word: "Given", means: "Every grant, quest reward and arc payout, with who gave it, to whom, what it is worth and where it came from. Example: \"9,000 credits to kira, by gm (openclaw), released by approval 12\"." },
    ],
  },
];
