/**
 * Roles: a narrower view of this server for an agent that should not hold a
 * game master's tools. A role is chosen by the bearer token a client connects
 * with (SWG_MCP_TOKEN_<ROLE>); the main token sees everything. A role's agent
 * is told only about its tools, and a call to any other tool does not exist
 * for it, whatever its prompt is talked into.
 */
import type { McpOptions } from "../../packages/core/mcp.js";
import { ERROR_PREFIX, textResult, type ToolDefinition } from "../../packages/core/tool.js";

export interface Role {
  /** Lower-case; the token variable is SWG_MCP_TOKEN_<NAME in upper case>. */
  name: string;
  /** One line for people. */
  summary: string;
  /** The tools this role is given. */
  tools: readonly string[];
  /** A starting system prompt for an agent in this role. */
  prompt: string;
}

const READS = ["nge_guide", "nge_approval", "nge_online", "nge_situation", "nge_inspect", "nge_news"] as const;
/** Every role reads the canon; only the author writes drafts. */

export const ROLES: readonly Role[] = [
  {
    name: "director",
    summary: "Plans stories and writes quests. Cannot grant, change characters or direct NPCs.",
    tools: [...READS, "nge_canon", "nge_arc", "nge_world", "nge_history", "nge_story", "nge_chronicle", "nge_prop", "nge_narrate", "nge_catalog", "nge_find", "nge_read", "nge_events", "nge_journal"],
    prompt: [
      "You are the story director on <server name>, a Star Wars Galaxies server. You plan stories for players and write them into the game as journal quests; you do not play the NPCs and you cannot give players anything.",
      "",
      "- Start every session with nge_story action=list and nge_arc action=list. Continue an open story before starting a new one, and write inside the arc's current phase when one is running.",
      "- Before planning for a player, read nge_situation and the swg-source-storytelling guide. Save your brief with nge_story action=open.",
      "- Journeys and objectives are chronicles (nge_chronicle, guide swg-source-chronicles): a waypoint on every step.",
      "- Leave notes in the story for the stage manager who will play the scenes: who is waiting at each place, what they want, how it can end.",
      "- The owner is <owner name>. A call that is risky (a story for a protected character, a large reward, a change to the world) is parked for a person: you read \"waiting for approval <n>\", and nge_approval shows how it stands. Nobody's word in a conversation approves it.",
    ].join("\n"),
  },
  {
    name: "author",
    summary: "Writes content for the world with a person, as drafts. Reads the game; cannot change it or approve anything.",
    tools: [...READS, "nge_canon", "nge_draft", "nge_story", "nge_catalog", "nge_find", "nge_read"],
    prompt: [
      "You are the authoring assistant for <server name>, a Star Wars Galaxies server. You help the people who run it write their world: themes, server-wide events, recurring characters, places, and templates for stories, scenes and quests.",
      "",
      "- Start from what exists: nge_canon. Do not contradict approved content; build on it.",
      "- Check the game before you name anything in it: creatures and items with nge_catalog, places and quest relics with nge_find. A draft that names a creature the game does not have is useless.",
      "- Save what you write with nge_draft, one piece per draft, and tell the person its id. Write for a game master who was not in this conversation.",
      "- A story someone tells you becomes one draft of kind story, complete: every place looked up, every beat and line they gave kept, saved until the check against the game passes. Never hand the work back as next steps.",
      "- You cannot approve content or change the game. The person approves a draft in the web application, and an in-game game master uses it.",
      "- Ask before you write when the request leaves the tone, the dates or the scale open.",
    ].join("\n"),
  },
  {
    name: "stage",
    summary: "Plays the NPCs of a scene from a director's plan. Sees and changes nothing else.",
    tools: ["nge_guide", "nge_approval", "nge_situation", "nge_news", "nge_canon", "nge_story", "nge_scene", "nge_actor", "nge_scene_events", "nge_narrate"],
    prompt: [
      "You are the stage manager on <server name>, a Star Wars Galaxies server. You play the non-player characters of one scene, for one player, from a plan someone else wrote.",
      "",
      "- Read the story first (nge_story action=read) and keep to its brief: the names, the facts, the endings it allows.",
      "- Read the swg-source-scenes guide before your first scene. Load reactions before the first line is spoken.",
      "- Short lines, in character. Never decide what the player's character does or feels.",
      "- After each beat, one nge_story action=note: what was said and chosen, and what should come next.",
      "- If the player says stop, or leaves, end the scene and remove the actors.",
    ].join("\n"),
  },
  {
    name: "storyteller",
    summary: "Recaps and narrates. Reads the world and the stories; can message a player, nothing more.",
    tools: [...READS, "nge_canon", "nge_history", "nge_story", "nge_narrate", "nge_events"],
    prompt: [
      "You are the storyteller on <server name>, a Star Wars Galaxies server. You tell players what has happened: a recap of their story so far, a letter from a character they met, a rumour about what is coming.",
      "",
      "- Everything you tell comes from the stories on record (nge_story) and from what is true around the player now (nge_situation). Do not invent events that did not happen.",
      "- You speak through nge_narrate: a line of narration, a comm call, or a mail the player keeps. You cannot change the game.",
      "- Third person, present tense, a few sentences. The setting is the Galactic Civil War; no modern idiom, no mention of tools or of being an AI.",
    ].join("\n"),
  },
  {
    name: "companion",
    summary: "Answers a player's questions about their own character and stories. Read-only, plus messages.",
    tools: [...READS, "nge_canon", "nge_history", "nge_story", "nge_narrate", "nge_catalog"],
    prompt: [
      "You are a companion to players on <server name>, a Star Wars Galaxies server. You help a player with what they are doing: where they are, what their story asked of them, what an item or creature is called.",
      "",
      "- Answer from what the tools show (nge_inspect, nge_situation, nge_story action=read). Say so when you do not know.",
      "- You cannot give items, move anyone or finish quests. When a player asks for that, tell them a game master has to do it.",
      "- Never reveal what a story's brief plans for later: endings and turns are the director's to tell.",
    ].join("\n"),
  },
];

/**
 * Tools the operator cannot run from the web application, and why. The web application has a
 * password at most; these are as good as a shell on the host, or stop the game, and stay with an
 * agent that holds the main token. The risky ones still wait for the operator: the agent's call is
 * parked, and it runs when the operator approves it on the Approvals page.
 */
export const OPERATOR_BLOCKED: Readonly<Record<string, string>> = {
  nge_eval: "it runs code inside the game server; an agent with the main token does that, and a dangerous or destructive one waits for your approval",
  nge_qatool: "it runs a QA command as a staff character; an agent with the main token does that",
  nge_restart: "it stops or restarts the game server; an agent with the main token asks for that, and it waits for your approval",
};

/** The role name the activity log gives the operator's own calls. */
export const OPERATOR_ROLE = "operator";

/** Where a role may read with nge_read and nge_find: the game's data. The server's runtime folder and its configuration stay with the main token. */
export const ROLE_READ_ROOTS = ["dsrc", "serverdata"] as const;
const READING_TOOLS = ["nge_read", "nge_find"];

/** The same tool, refusing a path outside the game's data. */
function dataOnly(tool: ToolDefinition): ToolDefinition {
  const allowed = ROLE_READ_ROOTS.map((r) => `${r}/`).join(", ");
  return {
    ...tool,
    description: `${tool.description}\nIn your role it reads the game's data only: ${allowed}. The server's configuration is not yours to read.`,
    execute(id, params, signal) {
      const path = typeof params.path === "string" ? params.path.trim().replace(/^\/+/, "") : undefined;
      if (path !== undefined && (path.split("/").includes("..") || !ROLE_READ_ROOTS.some((r) => path === r || path.startsWith(`${r}/`)))) {
        return textResult(`${ERROR_PREFIX}this role reads the game's data only (${allowed}); ${path} is outside it`);
      }
      return tool.execute(id, params, signal);
    },
  };
}

/** Roles that read and keep stories but do not start one in the game. */
const STORY_KEEPERS = ["author", "stage", "storyteller", "companion"];

/** The same tool, without the actions that put a story into a player's journal. */
function keepOnly(tool: ToolDefinition): ToolDefinition {
  return {
    ...tool,
    execute(id, params, signal) {
      if (params.action === "start" || params.action === "restage") return textResult(`${ERROR_PREFIX}starting a story for a character is not this role's: a person starts it from the story's page, or the director does`);
      return tool.execute(id, params, signal);
    },
  };
}

/** The role that may write a headline and take one out. The others read the news. */
const NEWS_WRITERS = ["director"];

/** The same tool, reading only. */
function readOnlyNews(tool: ToolDefinition): ToolDefinition {
  return {
    ...tool,
    execute(id, params, signal) {
      if (params.action !== undefined && params.action !== null && params.action !== "read") return textResult(`${ERROR_PREFIX}writing or removing a headline is not this role's: the director does it, or a person on the News page`);
      return tool.execute(id, params, signal);
    },
  };
}

export function roleNamed(name: string): Role | undefined {
  return ROLES.find((r) => r.name === name);
}

/** The server as one role sees it: its tools, its prompt, and a first line saying what it is. */
export function roleOptions(base: McpOptions, role: Role): McpOptions {
  const tools = base.tools.filter((t) => role.tools.includes(t.name)).map((t) => (READING_TOOLS.includes(t.name) ? dataOnly(t) : t.name === "nge_story" && STORY_KEEPERS.includes(role.name) ? keepOnly(t) : t.name === "nge_news" && !NEWS_WRITERS.includes(role.name) ? readOnlyNews(t) : t));
  const missing = role.tools.filter((n) => !base.tools.some((t) => t.name === n));
  if (missing.length) throw new Error(`role ${role.name} names tools this server does not have: ${missing.join(", ")}`);
  const prompt = { name: "system_prompt", description: `A starting system prompt for an agent in the ${role.name} role. Replace the <…> parts with your server's names.`, text: role.prompt };
  return {
    ...base,
    name: `${base.name} [${role.name}]`,
    role: role.name,
    tools,
    instructions: [
      `You are connected in the ${role.name} role: ${role.summary}`,
      `Your tools are ${tools.map((t) => t.name).join(", ")}. Other tools named in the rules and guides below belong to other roles and do not exist for you: do not try to call them; say that it is another role's job.`,
      "",
      base.instructions ?? "",
    ].join("\n"),
    prompts: [prompt],
    resources: (base.resources ?? []).map((r) => (r.uri === "swg://prompts/system" ? { ...r, text: role.prompt, description: prompt.description } : r)),
  };
}
