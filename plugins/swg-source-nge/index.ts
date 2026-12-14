// swg-source-nge: everything one agent needs for a SWG Source NGE galaxy (SWG Source swg-main, Java scripts, Oracle).
// Scaffold: no tools or channel yet. Tools nge_* and the channel swg-source-nge arrive
// with #28 (read-only tools), #29 (agent bridge) and #31 (channel), built on packages/docker-engine and packages/server-driver.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";

export default function register(api: OpenClawPluginApi) {
  api.logger?.info?.("[swg-source-nge] scaffold: no tools registered yet");
}
