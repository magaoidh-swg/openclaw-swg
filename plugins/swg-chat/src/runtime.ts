// Same runtime-store pattern as extensions/a2a/src/runtime.ts.
import { createPluginRuntimeStore, type PluginRuntime } from "openclaw/plugin-sdk/runtime-store";

const { setRuntime: setSwgChatRuntime, getRuntime: getSwgChatRuntime } =
  createPluginRuntimeStore<PluginRuntime>({
    pluginId: "swg-chat",
    errorMessage: "swg-chat channel runtime not initialized",
  });

export { getSwgChatRuntime, setSwgChatRuntime };
