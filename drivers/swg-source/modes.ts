/**
 * The settings of this driver's modes that a person changes on the Agents page (packages/core/modes.ts
 * holds them for every driver), bound to this driver's modes (roles.ts).
 */
import type { ApprovalPolicy } from "../../packages/core/approvals.js";
import type { AutonomyDecision } from "../../packages/core/autonomy.js";
import * as core from "../../packages/core/modes.js";
import type { Agent, StoredSetting } from "../../packages/core/store.js";
import type { WebMode } from "../../packages/web/api.js";
import { MODES } from "./roles.js";
import type { NgeSettings } from "./server.js";

export { policiesOffered, roleContext, testCharactersNow, testListChange, TEST_CHARACTERS_MAX } from "../../packages/core/modes.js";

export type ModeSettings = Pick<NgeSettings, "approvalPolicy" | "testCharacters" | "protectedCharacters" | "databaseUrl" | "storyFile" | "ruleset" | "rules">;

const BOOK = { modes: MODES };

/** A role's policy and where it comes from: saved, the settings file, or built in. */
export const policyFrom = (settings: Pick<NgeSettings, "approvalPolicy">, name: string, saved: Record<string, StoredSetting> = {}): { policy: ApprovalPolicy; from: WebMode["policyFrom"]; said?: ApprovalPolicy } =>
  core.policyFrom(BOOK, settings, name, saved);

/** The policy a mode is held to for one that was saved or set in the settings file. */
export const policyRead = (name: string, policy: ApprovalPolicy): ApprovalPolicy => core.policyRead(BOOK, name, policy);

/** May this call of a mode at `autonomous` pass its risky reasons with nobody asked? */
export const autonomyNow = (settings: ModeSettings, name: string, tool: string, args: Record<string, unknown>, nowMs: number): Promise<AutonomyDecision> => core.autonomyNow(BOOK, settings, name, tool, args, nowMs);

/** A role's policy as it stands now; the strictest when the store cannot be read. */
export const policyNow = (settings: ModeSettings, role: string): Promise<ApprovalPolicy> => core.policyNow(BOOK, settings, role);

/** Every mode as the Agents page shows it. */
export const modesView = (settings: ModeSettings, tokens: Readonly<Record<string, { as?: string }>>, allTools: readonly string[], agents: readonly Agent[] = [], nowMs: number = Date.now()): Promise<WebMode[]> =>
  core.modesView(BOOK, settings, tokens, allTools, agents, nowMs);

/** Would saving this policy let the mode act with nobody asked? Such a change asks for the web application's password again. */
export const loosens = (name: string, policy: unknown): boolean => core.loosens(BOOK, name, policy);

/** Save what a person chose for one mode. */
export const saveMode = (settings: ModeSettings, name: string, change: { policy?: unknown; testCharacters?: unknown; paused?: unknown; why?: unknown }, by: string, now: string): Promise<void> =>
  core.saveMode(BOOK, settings, name, change, by, now);
