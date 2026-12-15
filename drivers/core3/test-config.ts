// Core3 (Pre-CU) settings the dm tests boot with, against the shared fake Docker.

/** Plugin config every test boots with: neutral names, every key set. */
export const TEST_CONFIG = {
  serverContainer: "game",
  databaseContainer: "game-db",
  consoleCommand: "send-console",
  onlineFile: "log/who.json",
  agentScriptsDir: "/core3/bin/scripts/custom_scripts/agent",
  backupsDir: "/backups",
  scriptsDir: "/srv/agent/scripts",
  defaultLuaModule: "Dm",
} as const;

/** Where the server reads TEST_CONFIG.onlineFile from (coreDir + onlineFile). */
export const WHO_PATH = "/core3/bin/log/who.json";

/** The fake Docker the dm tests run against: Core3's who file and console command. */
export const CORE3_FAKE_DOCKER = { whoPath: WHO_PATH, okCommands: [TEST_CONFIG.consoleCommand] } as const;
