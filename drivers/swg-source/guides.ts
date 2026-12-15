/**
 * The driver's skills and system prompt example, served three ways so every
 * kind of client reaches them: the nge_guide tool (any client), MCP resources
 * (swg://skills/<name>, swg://prompts/system) and the MCP prompt system_prompt.
 * The text is baked in by scripts/gen.mjs from skills/swg-source/ and
 * prompts/swg-source.md.
 */
import { ERROR_PREFIX, textResult, type PromptDefinition, type ResourceDefinition, type ToolDefinition } from "../../packages/core/tool.js";
import { GUIDES, SYSTEM_PROMPT } from "./guides.generated.js";

const MARKDOWN = "text/markdown";

export function guideTool(): ToolDefinition {
  const list = GUIDES.map((g) => `- ${g.name}: ${g.description}`).join("\n");
  return {
    name: "nge_guide",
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
      properties: { topic: { type: "string", enum: GUIDES.map((g) => g.name), description: "The guide to read. Omit to list them." } },
    },
    execute(_id, params) {
      const topic = params.topic;
      if (topic === undefined || topic === null || topic === "") return textResult(`Guides (call again with topic=<name>):\n${list}`);
      const guide = GUIDES.find((g) => g.name === topic);
      if (!guide) return textResult(`${ERROR_PREFIX}no guide named ${String(topic)}; guides: ${GUIDES.map((g) => g.name).join(", ")}`);
      return textResult(guide.body);
    },
  };
}

export function guideResources(): ResourceDefinition[] {
  return [
    ...GUIDES.map((g) => ({ uri: `swg://skills/${g.name}`, name: g.name, description: g.description, mimeType: MARKDOWN, text: g.body })),
    {
      uri: "swg://prompts/system",
      name: "system-prompt-example",
      description: "A starting system prompt for an agent acting as game master on this kind of server. Replace the <…> parts.",
      mimeType: MARKDOWN,
      text: SYSTEM_PROMPT,
    },
  ];
}

export function guidePrompts(): PromptDefinition[] {
  return [
    {
      name: "system_prompt",
      description: "A starting system prompt for an agent acting as game master on a SWG Source (NGE) server. Replace the <…> parts with your server's names.",
      text: SYSTEM_PROMPT,
    },
  ];
}
