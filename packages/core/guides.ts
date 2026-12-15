/**
 * A driver's skills and system prompt example, served three ways so every kind
 * of client reaches them: a guide tool (any client), MCP resources
 * (swg://skills/<name>, swg://prompts/system) and the MCP prompt system_prompt.
 * The text is baked into each driver by scripts/gen.mjs.
 */
import { ERROR_PREFIX, textResult, type PromptDefinition, type ResourceDefinition, type ToolDefinition } from "./tool.js";

export interface Guide {
  name: string;
  description: string;
  body: string;
}

const MARKDOWN = "text/markdown";

/** `toolName` is the driver's own, e.g. nge_guide. */
export function guideTool(toolName: string, guides: readonly Guide[]): ToolDefinition {
  const list = guides.map((g) => `- ${g.name}: ${g.description}`).join("\n");
  return {
    name: toolName,
    label: "How-to guides",
    description: [
      "Read-only. Return a how-to guide for multi-step work on this server. The tools describe themselves; a guide covers what no single tool can: the order of work across tools, how the game's data is laid out, what to do when things go wrong.",
      "Without `topic`: the list of guides. With `topic`: that guide in full.",
      "Guides:",
      list,
    ].join("\n"),
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: { topic: { type: "string", enum: guides.map((g) => g.name), description: "The guide to read. Omit to list them." } },
    },
    execute(_id, params) {
      const topic = params.topic;
      if (topic === undefined || topic === null || topic === "") return textResult(`Guides (call again with topic=<name>):\n${list}`);
      const guide = guides.find((g) => g.name === topic);
      if (!guide) return textResult(`${ERROR_PREFIX}no guide named ${String(topic)}; guides: ${guides.map((g) => g.name).join(", ")}`);
      return textResult(guide.body);
    },
  };
}

export function guideResources(guides: readonly Guide[], systemPrompt: string): ResourceDefinition[] {
  return [
    ...guides.map((g) => ({ uri: `swg://skills/${g.name}`, name: g.name, description: g.description, mimeType: MARKDOWN, text: g.body })),
    {
      uri: "swg://prompts/system",
      name: "system-prompt-example",
      description: "A starting system prompt for an agent acting as game master on this kind of server. Replace the <…> parts.",
      mimeType: MARKDOWN,
      text: systemPrompt,
    },
  ];
}

/** `serverKind` completes "…game master on a <serverKind> server", e.g. "SWG Source (NGE)". */
export function guidePrompts(systemPrompt: string, serverKind: string): PromptDefinition[] {
  return [
    {
      name: "system_prompt",
      description: `A starting system prompt for an agent acting as game master on a ${serverKind} server. Replace the <…> parts with your server's names.`,
      text: systemPrompt,
    },
  ];
}
