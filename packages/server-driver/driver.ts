/**
 * What every era's dungeon master can ask of its game server, whatever the engine.
 *
 * - swg-emu-precu: Core3 (SWGEmu), Lua and MariaDB. `createServer` in
 *   plugins/swg-emu-precu/dm/server.ts implements this and adds Core3-only calls
 *   (Lua, console, the agent's scripts, eval, overrides).
 * - swg-source-nge, swg-source-cuh: SWG Source (swg-main), Java scripts and Oracle.
 *   One SwgMainDriver will serve both, with a profile per era.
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
