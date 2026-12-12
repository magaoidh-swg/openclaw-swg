import { defineChannelPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { swgChannelPlugin } from "./src/channel.js";
import { setSwgChatRuntime } from "./src/runtime.js";

export default defineChannelPluginEntry({
  id: "swg-chat",
  name: "SWG Chat",
  description: "Staff talk to the OpenClaw agent with /tell on a SWGEmu server.",
  plugin: swgChannelPlugin,
  setRuntime: setSwgChatRuntime,
});
