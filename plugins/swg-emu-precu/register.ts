import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { createDockerClient } from "../../packages/docker-engine/docker.js";
import { REQUIRED_KEYS } from "../../drivers/core3/server.js";
import { createTools, resolveSettings } from "../../drivers/core3/tools.js";

/** The precu_* tools. Called from the plugin entry (index.ts) and directly by the tests. */
export function registerDm(api: OpenClawPluginApi) {
  const settings = resolveSettings(api.pluginConfig);
  const unset = Object.keys(REQUIRED_KEYS).filter((key) => settings[key as keyof typeof REQUIRED_KEYS] === undefined);
  api.logger?.info?.(
    `[swg-emu-precu] server=${settings.serverContainer ?? "-"} database=${settings.databaseContainer ?? "-"} socket=${settings.socketPath} coreDir=${settings.coreDir} luaModule=${settings.defaultLuaModule ?? "-"}` +
      (unset.length ? ` not set: ${unset.join(", ")} (tools that need them refuse)` : ""),
  );
  const docker = createDockerClient({
    socketPath: settings.socketPath,
    timeoutMs: settings.requestTimeoutMs,
  });
  // direct-only: keep each tool visible instead of cataloguing it behind Tool Search
  for (const tool of createTools(settings, docker)) api.registerTool({ ...tool, catalogMode: "direct-only" });
}
