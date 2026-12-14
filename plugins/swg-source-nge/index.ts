// swg-source-nge: everything one agent needs for a SWG Source NGE galaxy (swg-main, Java scripts, Oracle).
//   - the dungeon-master tools nge_* (dm/), over the Docker Engine socket. Read-only so
//     far (#28): status, online, logs, console, sql, find, read
//   - the channel `swg-source-nge` arrives with the agent bridge (#29) and #31
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { registerDm } from "./dm/register.js";

export default function register(api: OpenClawPluginApi) {
  registerDm(api);
}
