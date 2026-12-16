// swg-emu-precu: the in-game /tell channel for a SWGEmu (Core3) Pre-CU galaxy.
// Staff talk to the agent with /tell, through the Core3 REST API (chat/).
// It registers no tools: the agent's tools come from the swg-gamemaster server
// run with the core3 driver (docs/mcp-server.md), which any MCP client can use.
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { swgChannelPlugin } from "./chat/channel.js";
import { setSwgChatRuntime } from "./chat/runtime.js";
import manifest from "./openclaw.plugin.json" with { type: "json" };

export default defineChannelPluginEntry({
  id: "swg-emu-precu",
  name: "SWGEmu Pre-CU",
  description: "The in-game /tell channel for a SWGEmu (Core3) Pre-CU server. Tools come from the swg-gamemaster server.",
  plugin: swgChannelPlugin,
  // The channel's settings are under channels.swg-emu-precu; the plugin itself has none.
  configSchema: { schema: manifest.configSchema },
  setRuntime: setSwgChatRuntime,
});
