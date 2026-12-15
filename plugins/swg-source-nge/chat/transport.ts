// The channel's way into the cluster: the same driver the nge_* tools use.
// Inbound tells are tailed from inboxFile; replies go out as the bridge's
// `tell` verb, from agentChatName.
import { createDockerClient, type DockerClient } from "../../../packages/docker-engine/docker.js";
import { createServer, type NgeServer, type NgeSettings } from "../../../drivers/swg-source/server.js";
import { createTailer, type Tailer } from "../../../drivers/swg-source/tail.js";
import { posix } from "node:path";

export interface NgeTransport {
  server: NgeServer;
  inbox: Tailer;
  settings: NgeSettings;
}

export function createTransport(settings: NgeSettings, docker?: DockerClient): NgeTransport {
  const client = docker ?? createDockerClient({ socketPath: settings.socketPath, timeoutMs: settings.requestTimeoutMs });
  const server = createServer(settings, client);
  const container = settings.serverContainer;
  const path = posix.isAbsolute(settings.inboxFile) ? settings.inboxFile : posix.join(settings.swgMainDir, settings.inboxFile);
  const inbox = createTailer(path, async (cmd, signal) => {
    if (!container) throw new Error("plugins.entries.swg-source-nge.config.serverContainer is not set");
    return client.exec(container, cmd, signal ? { signal } : undefined);
  });
  return { server, inbox, settings };
}

/** Send a reply as tells (split at 512 characters). Returns how many went out. */
export async function sendTells(t: NgeTransport, to: string, text: string, signal?: AbortSignal): Promise<number> {
  const r = await t.server.gm.sendTell(to, text, signal);
  return r.parts.length;
}
