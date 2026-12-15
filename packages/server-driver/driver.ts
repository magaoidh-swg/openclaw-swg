/**
 * What every driver can be asked of its game server, whatever the engine.
 *
 * - drivers/core3: Core3 (SWGEmu), Lua and MariaDB. Its server.ts implements
 *   this and adds Core3-only calls (Lua, console, the agent's scripts, eval,
 *   overrides).
 * - drivers/swg-source: SWG Source (swg-main), Java scripts and Oracle, for an
 *   NGE server or a CU hybrid on the same engine. Its server.ts implements this
 *   and adds the GM bridge.
 *
 * Every method returns the text the agent reads, and throws a refusal the tool
 * layer turns into an `error: ...` line. Arguments are `unknown` because they come
 * straight from tool calls and each driver validates its own.
 */

export interface LogsOptions {
  since?: unknown;
  tail?: unknown;
  grep?: unknown;
}

export interface FindOptions {
  pattern: unknown;
  regex?: unknown;
  path?: unknown;
  max?: unknown;
}

/** The part of a backup record every era shares; drivers add their own fields. */
export interface BackupRecordBase {
  /** Epoch ms when the backup started. */
  at: number;
  /** Where the backup was written, as the server sees it. */
  dir: string;
}

export interface ServerDriver<Backup extends BackupRecordBase = BackupRecordBase> {
  /** Container state, readiness and anything the engine reports about itself. */
  status(signal?: AbortSignal): Promise<string>;
  /** Who is online now. */
  online(signal?: AbortSignal): Promise<string>;
  /** Recent server log lines. */
  logs(opts: LogsOptions, signal?: AbortSignal): Promise<string>;
  /** Search the server's scripts and data. */
  find(opts: FindOptions, signal?: AbortSignal): Promise<string>;
  /** Read one file of the server's scripts, config or docs, with line numbers. */
  read(path: unknown, fromLine: unknown, maxLines: unknown, signal?: AbortSignal): Promise<string>;
  /** A read-only query against the world database. */
  sql(query: unknown, signal?: AbortSignal): Promise<string>;
  /** Ask the server to write the world to its database now. */
  save(signal?: AbortSignal): Promise<string>;
  /** Back up the world database. */
  backup(label: unknown, signal?: AbortSignal): Promise<string>;
  /** Guarded stop | start | restart. */
  restart(action: unknown, signal?: AbortSignal): Promise<string>;
  /** The newest backup this driver took, complete or not. */
  lastBackup(): Backup | null;
}
