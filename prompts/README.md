# System prompt examples

A starting system prompt for an agent on each kind of server. The servers differ in what they are
and in what a game master can do on them, so the prompts differ; do not merge them.

| File | Server | Served as |
|---|---|---|
| [swg-source.md](swg-source.md) | SWG Source (NGE; a CU hybrid on the same engine) | The `swg-source` driver's MCP prompt `system_prompt` and resource `swg://prompts/system`, for the main token (developer mode). The other modes each get a prompt written for them, in `drivers/swg-source/roles.ts` |
| [core3.md](core3.md) | Core3 (SWGEmu, Pre-CU) | The `core3` driver's MCP prompt `system_prompt` and resource `swg://prompts/system` |

How the pieces fit:

- **Server instructions** (sent by the MCP server on connect) carry the rules that hold for every
  agent on that server. You do not copy them into your prompt.
- **This prompt** is yours to edit: who the agent is on your server, who the owner is, which
  characters are staff, the tone. Replace the `<…>` parts.
- **Tools** document themselves, and **skills** ([`skills/`](../skills/README.md), or the guide
  tool) cover the multi-step work.

After editing a prompt run `bun run gen`.
