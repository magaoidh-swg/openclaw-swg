/** This driver's skills and system prompt example (see packages/core/guides.ts). */
import { guidePrompts as prompts, guideResources as resources, guideTool as tool } from "../../packages/core/guides.js";
import type { PromptDefinition, ResourceDefinition, ToolDefinition } from "../../packages/core/tool.js";
import { GUIDES, SYSTEM_PROMPT } from "./guides.generated.js";

export const guideTool = (): ToolDefinition => tool("nge_guide", GUIDES);
export const guideResources = (): ResourceDefinition[] => resources(GUIDES, SYSTEM_PROMPT);
export const guidePrompts = (): PromptDefinition[] => prompts(SYSTEM_PROMPT, "SWG Source (NGE)");
