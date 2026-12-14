// Same runtime-store pattern as extensions/a2a/src/runtime.ts.
import { createPluginRuntimeStore, type PluginRuntime } from "openclaw/plugin-sdk/runtime-store";

const { setRuntime: setSwgChatRuntime, getRuntime: getSwgChatRuntime } =
  createPluginRuntimeStore<PluginRuntime>({
    pluginId: "swg-emu-precu",
    errorMessage: "swg-emu-precu channel runtime not initialized",
  });

export { getSwgChatRuntime, setSwgChatRuntime };
