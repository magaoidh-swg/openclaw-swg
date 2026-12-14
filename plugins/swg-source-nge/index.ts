// swg-source-nge: everything one agent needs for a SWG Source NGE galaxy (swg-main, Java scripts, Oracle).
//   - the dungeon-master tools nge_* (dm/), over the Docker Engine socket: read-only
//     tools (#28), game-master verbs over the agent bridge (#29, #34), backup and a
//     guarded restart
//   - the channel `swg-source-nge` (chat/): staff talk to the agent with /tell (#31)
// OpenClaw calls registerFull in full and tool-discovery modes, so the tools
// register there; the channel registers in every mode but cli-metadata.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { ngeChannelPlugin } from "./chat/channel.js";
import { setNgeChatRuntime } from "./chat/runtime.js";
import { registerDm } from "./dm/register.js";
import manifest from "./openclaw.plugin.json" with { type: "json" };

export default defineChannelPluginEntry({
  id: "swg-source-nge",
  name: "SWG Source NGE",
  description: "Dungeon-master tools (nge_*) and the in-game /tell channel for a SWG Source NGE server.",
  plugin: ngeChannelPlugin,
  // Without this the entry would declare an empty plugin config; the dm settings live here.
  configSchema: { schema: manifest.configSchema },
  setRuntime: setNgeChatRuntime,
  registerFull: (api) => registerDm(api as OpenClawPluginApi),
});
