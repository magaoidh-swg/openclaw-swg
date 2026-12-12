import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { createDockerClient } from "./docker.js";
import { REQUIRED_KEYS } from "./server.js";
import { createTools, resolveSettings } from "./tools.js";

export default function register(api: OpenClawPluginApi) {
  const settings = resolveSettings(api.pluginConfig);
  const unset = Object.keys(REQUIRED_KEYS).filter((key) => settings[key as keyof typeof REQUIRED_KEYS] === undefined);
  api.logger?.info?.(
    `[swg-dm] server=${settings.serverContainer ?? "-"} database=${settings.databaseContainer ?? "-"} socket=${settings.socketPath} coreDir=${settings.coreDir} luaModule=${settings.defaultLuaModule ?? "-"}` +
      (unset.length ? ` not set: ${unset.join(", ")} (tools that need them refuse)` : ""),
  );
  const docker = createDockerClient({
    socketPath: settings.socketPath,
    timeoutMs: settings.requestTimeoutMs,
  });
  for (const tool of createTools(settings, docker)) api.registerTool(tool);
}
