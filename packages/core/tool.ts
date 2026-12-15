/**
 * A tool as every driver defines it, whatever serves it: the MCP server
 * (mcp.ts) or a host adapter such as an OpenClaw plugin. Nothing here or in a
 * driver may import a host's SDK.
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
  /** Returns the text the agent reads. A refusal is text starting with `error: `, not a throw. */
  execute(id: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> | ToolResult;
};

/** The convention every driver's tools follow for a refusal or failure. */
export const ERROR_PREFIX = "error: ";

export function textResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}
