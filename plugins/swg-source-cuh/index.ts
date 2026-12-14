// swg-source-cuh: everything one agent needs for a SWG Source CU Hybrid galaxy (the swgcu-* fork of SWG Source, Java scripts, Oracle).
// Scaffold: no tools or channel yet. Tools cuh_* and the channel swg-source-cuh arrive
// with #30 (tools on the shared SWG Source driver) and #31 (channel), built on packages/docker-engine and packages/server-driver.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";

export default function register(api: OpenClawPluginApi) {
  api.logger?.info?.("[swg-source-cuh] scaffold: no tools registered yet");
}
