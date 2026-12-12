import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { createDockerClient } from "./docker.js";
import { createTools, resolveSettings } from "./tools.js";

export default function register(api: OpenClawPluginApi) {
  const settings = resolveSettings(api.pluginConfig);
  api.logger?.info?.(
    `[swg-dm] server=${settings.serverContainer} database=${settings.databaseContainer} socket=${settings.socketPath} requestTimeoutMs=${settings.requestTimeoutMs} luaWaitMs=${settings.luaWaitMs} scriptsDir=${settings.scriptsDir}`,
  );
  const docker = createDockerClient({
    socketPath: settings.socketPath,
    timeoutMs: settings.requestTimeoutMs,
  });
  for (const tool of createTools(settings, docker)) api.registerTool(tool);
}
