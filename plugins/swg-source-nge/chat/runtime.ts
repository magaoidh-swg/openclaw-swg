// Same runtime-store pattern as swg-emu-precu/chat/runtime.ts.
import { createPluginRuntimeStore, type PluginRuntime } from "openclaw/plugin-sdk/runtime-store";

const { setRuntime: setNgeChatRuntime, getRuntime: getNgeChatRuntime } = createPluginRuntimeStore<PluginRuntime>({
  pluginId: "swg-source-nge",
  errorMessage: "swg-source-nge channel runtime not initialized",
});

export { getNgeChatRuntime, setNgeChatRuntime };
