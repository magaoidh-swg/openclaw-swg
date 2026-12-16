// The channel's way into the cluster: the same driver the game master's tools use.
// Inbound tells are tailed from inboxFile, and what scene actors sense from
// eventsFile; replies go out as the bridge's `tell` verb, from agentChatName.
import { createDockerClient, type DockerClient } from "../../../packages/docker-engine/docker.js";
import { createServer, type NgeServer, type NgeSettings } from "../../../drivers/swg-source/server.js";
import { createTailer, type Tailer } from "../../../drivers/swg-source/tail.js";
import { posix } from "node:path";

export interface NgeTransport {
  server: NgeServer;
  inbox: Tailer;
  /** The bridge's events file: what scene actors sense is read from it. */
  events: Tailer;
  settings: NgeSettings;
}

export function createTransport(settings: NgeSettings, docker?: DockerClient): NgeTransport {
  const client = docker ?? createDockerClient({ socketPath: settings.socketPath, timeoutMs: settings.requestTimeoutMs });
  const server = createServer(settings, client);
  const container = settings.serverContainer;
  const path = posix.isAbsolute(settings.inboxFile) ? settings.inboxFile : posix.join(settings.swgMainDir, settings.inboxFile);
  const exec = async (cmd: string[], signal?: AbortSignal) => {
    if (!container) throw new Error("plugins.entries.swg-source-nge.config.serverContainer is not set");
    return client.exec(container, cmd, signal ? { signal } : undefined);
  };
  const inbox = createTailer(path, exec);
  const events = createTailer(posix.isAbsolute(settings.eventsFile) ? settings.eventsFile : posix.join(settings.swgMainDir, settings.eventsFile), exec);
  return { server, inbox, events, settings };
}

/** Send a reply as tells (split at 512 characters). Returns how many went out. */
export async function sendTells(t: NgeTransport, to: string, text: string, signal?: AbortSignal): Promise<number> {
  const r = await t.server.gm.sendTell(to, text, signal);
  return r.parts.length;
}
