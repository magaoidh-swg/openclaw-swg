/**
 * A tool as every driver defines it, whatever serves it: the MCP server
 * (mcp.ts). Nothing here or in a driver may import an agent host's SDK.
 */
export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
};

export type ToolDefinition = {
  /** snake_case, unique within one server. */
  name: string;
  /** Short human-readable title. */
  label?: string;
  /** What the model reads: what it does, when to use it, what to call first. */
  description: string;
  /** JSON Schema for the arguments. */
  parameters: Record<string, unknown>;
  /**
   * Normalises and validates the arguments once, before any limit, approval or the tool itself reads them (#566): what it
   * returns is what every check sees, what a parked call keeps and what the tool runs with. Throws a sentence to refuse.
   */
  prepare?(params: Record<string, unknown>): Record<string, unknown>;
  /** Checks a rule that binds every role before any limit or policy can request approval. A refusal also closes every waiting approval of the same call. */
  preflight?(params: Record<string, unknown>, signal?: AbortSignal): Promise<string | undefined>;
  /** Returns the text the agent reads. A refusal is text starting with `error: `, not a throw. */
  execute(id: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> | ToolResult;
};

/** The convention every driver's tools follow for a refusal or failure. */
export const ERROR_PREFIX = "error: ";

export function textResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}

/** Reference text a client can list and read (MCP resources): guides, the system prompt example. */
export type ResourceDefinition = {
  /** e.g. swg://skills/<name> */
  uri: string;
  name: string;
  description: string;
  mimeType: string;
  text: string;
};

/** A ready-made prompt a client can fetch (MCP prompts). */
export type PromptDefinition = {
  name: string;
  description: string;
  text: string;
};
