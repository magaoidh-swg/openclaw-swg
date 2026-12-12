// channels.swg.token may be a SecretRef. Contract shape from
// docs/plugins/sdk-channel-plugins.md ("secret-contract-api.ts").
import { createSimpleChannelSecretContract } from "openclaw/plugin-sdk/channel-secret-basic-runtime";

export const channelSecrets = createSimpleChannelSecretContract({
  channelKey: "swg",
  label: "Star Wars Galaxies",
  accountFields: ["token"],
  channelFields: ["token"],
  mode: "account-inheritance",
});

export const { secretTargetRegistryEntries, collectRuntimeConfigAssignments } = channelSecrets;
