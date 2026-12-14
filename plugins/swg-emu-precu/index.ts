// swg-emu-precu: everything one agent needs for a SWGEmu (Core3) Pre-CU galaxy.
//   - the dungeon-master tools precu_* (dm/), over the Docker Engine socket
//   - the channel `swg-emu-precu` (chat/): staff talk to the agent with /tell,
//     through the Core3 REST API
// OpenClaw calls registerFull in full and tool-discovery modes, so the tools
// register there; the channel registers in every mode but cli-metadata.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { swgChannelPlugin } from "./chat/channel.js";
import { setSwgChatRuntime } from "./chat/runtime.js";
import { registerDm } from "./dm/register.js";
import manifest from "./openclaw.plugin.json" with { type: "json" };

export default defineChannelPluginEntry({
  id: "swg-emu-precu",
  name: "SWGEmu Pre-CU",
  description: "Dungeon-master tools (precu_*) and the in-game /tell channel for a SWGEmu (Core3) Pre-CU server.",
  plugin: swgChannelPlugin,
  // Without this the entry would declare an empty plugin config; the dm settings live here.
  configSchema: { schema: manifest.configSchema },
  setRuntime: setSwgChatRuntime,
  registerFull: (api) => registerDm(api as OpenClawPluginApi),
});
