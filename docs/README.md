# Documentation

| Document | What it records |
|---|---|
| [adr/0001-mcp-server-and-gm-bridge.md](adr/0001-mcp-server-and-gm-bridge.md) | The decision: an MCP server any agent can use, a thin game-master endpoint in each game server, one driver per engine |
| [design/architecture.md](design/architecture.md) | The whole design: layers, what is shared and what is per engine, repository layout, deployment, guidance for agents, order of work |
| [design/gm-bridge-protocol.md](design/gm-bridge-protocol.md) | The SWG Source game-master bridge (`gm.gm_bridge`): wire format, verbs, events, rules for adding a verb |
| [mcp-server.md](mcp-server.md) | Running the MCP server and connecting a client |
| [NGE-PLAN.md](NGE-PLAN.md) | The earlier plan for the NGE plugin (superseded by the ADR where they differ) |

Architecture decision records live in `adr/`, numbered, one decision each. A decision is changed by
a new record that supersedes the old one, never by rewriting it.
