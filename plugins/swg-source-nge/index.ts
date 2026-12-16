// swg-source-nge: the in-game /tell channel for a SWG Source NGE galaxy.
// Staff talk to the agent with /tell <agentChatName>; replies go back as tells.
// It registers no tools: the agent's tools come from the swg-gamemaster server
// (docs/mcp-server.md), which any MCP client can use. The plugin config names
// the deployment, because the channel reads the tells inbox and sends tells
// through the GM bridge.
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { ngeChannelPlugin } from "./chat/channel.js";
import { setNgeChatRuntime } from "./chat/runtime.js";
import manifest from "./openclaw.plugin.json" with { type: "json" };

export default defineChannelPluginEntry({
  id: "swg-source-nge",
  name: "SWG Source NGE",
  description: "The in-game /tell channel for a SWG Source NGE server. Tools come from the swg-gamemaster server.",
  plugin: ngeChannelPlugin,
  // Without this the entry would declare an empty plugin config; the deployment settings live here.
  configSchema: { schema: manifest.configSchema },
  setRuntime: setNgeChatRuntime,
});
