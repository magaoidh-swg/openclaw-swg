# System prompt examples

A starting system prompt for an agent on each kind of server. The servers differ in what they are
and what a game master can do on them, so the prompts differ; do not merge them.

| File | Server | Status |
|---|---|---|
| [swg-source.md](swg-source.md) | SWG Source (NGE; the CU hybrid uses the same engine) | Tools and skills exist; this is what the MCP server's `system_prompt` prompt returns |
| [core3.md](core3.md) | Core3 (SWGEmu, Pre-CU) | Describes the OpenClaw plugin's `precu_*` tools; the Core3 driver is not on the MCP server yet |

How the pieces fit:

- **Server instructions** (sent by the MCP server on connect) carry the rules that hold for every
  agent on that server. You do not copy them into your prompt.
- **This prompt** is yours to edit: who the agent is on your server, who the owner is, which
  characters are staff, the tone. Replace the `<…>` parts.
- **Tools** document themselves, and **skills** (`skills/`, or the `nge_guide` tool) cover the
  multi-step work.

An MCP client that supports prompts can fetch the SWG Source one from the server as
`system_prompt`; it is also the resource `swg://prompts/system`.
