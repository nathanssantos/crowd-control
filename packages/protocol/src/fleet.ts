import { z } from 'zod';

export const OBSERVATION_ROUTE = '/hooks/observation';
export const OBSERVATION_SECRET_HEADER = 'x-crowd-control-hook';
export const OBSERVATION_PID_HEADER = 'x-crowd-control-pid';
export const MANAGED_SESSION_VARIABLE = 'CROWD_CONTROL_MANAGED';

export const terminalStateSchema = z.enum(['working', 'waiting', 'idle', 'failed', 'unknown']);
export type TerminalState = z.infer<typeof terminalStateSchema>;

export const terminalWaitSchema = z.object({
  kind: z.enum(['question', 'permission', 'other']),
  toolName: z.string().nullable(),
  text: z.string(),
  options: z.array(z.string()),
  since: z.string(),
});
export type TerminalWait = z.infer<typeof terminalWaitSchema>;

export const terminalAgentSchema = z.object({
  id: z.string(),
  agentType: z.string().nullable(),
});
export type TerminalAgent = z.infer<typeof terminalAgentSchema>;

export const terminalSessionSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  directory: z.string(),
  title: z.string().nullable(),
  state: terminalStateSchema,
  waiting: terminalWaitSchema.nullable(),
  agents: z.array(terminalAgentSchema),
  startedAt: z.string(),
  lastActivityAt: z.string(),
});
export type TerminalSession = z.infer<typeof terminalSessionSchema>;

export const observationHookSchema = z.object({
  event: z.string(),
  matcher: z.string().nullable(),
  command: z.string(),
});
export type ObservationHook = z.infer<typeof observationHookSchema>;

export const observationStateSchema = z.enum([
  'not_installed',
  'installed',
  'outdated',
  'unreadable',
]);
export type ObservationState = z.infer<typeof observationStateSchema>;

export const observationStatusSchema = z.object({
  state: observationStateSchema,
  settingsFile: z.string(),
  settingsFileExists: z.boolean(),
  fingerprint: z.string(),
  hooks: z.array(observationHookSchema),
  adds: z.string(),
  otherHooks: z.number().int().nonnegative(),
  rewritesLayout: z.boolean(),
  secretFile: z.string(),
  backupDirectory: z.string(),
  hooksDisabled: z.boolean(),
  claudeVersion: z.string().nullable(),
  oldestClaudeVersion: z.string(),
  claudeVersionSupported: z.boolean().nullable(),
  lastBackup: z.string().nullable(),
  lastEventAt: z.string().nullable(),
});
export type ObservationStatus = z.infer<typeof observationStatusSchema>;

export const changeObservationBodySchema = z.object({ fingerprint: z.string().min(1) });
export type ChangeObservationBody = z.infer<typeof changeObservationBodySchema>;

export const heavyWorkSchema = z.object({
  toolUseId: z.string(),
  sessionId: z.string(),
  projectId: z.string(),
  agentId: z.string().nullable(),
  label: z.string(),
  command: z.string(),
  resources: z.array(z.string()),
});
export type HeavyWork = z.infer<typeof heavyWorkSchema>;

export const MACHINE_RESOURCE = 'machine';
const MAX_HEAVY_COMMANDS = 40;
const MAX_HEAVY_TEXT = 200;
const MAX_RESOURCES = 20;
const heavyText = z.string().trim().min(1).max(MAX_HEAVY_TEXT);

export const heavyCommandSchema = z.object({
  label: heavyText,
  command: heavyText,
  resources: z.array(heavyText).max(MAX_RESOURCES).default([]),
});
export type HeavyCommand = z.infer<typeof heavyCommandSchema>;

export const heavyWorkDeclarationSchema = z.object({
  heavyWork: z.array(heavyCommandSchema).max(MAX_HEAVY_COMMANDS).default([]),
});

export const heavyWorkResponseSchema = z.object({
  commands: z.array(heavyCommandSchema),
  problem: z.string().nullable(),
});
export type HeavyWorkResponse = z.infer<typeof heavyWorkResponseSchema>;

export const worktreeStateSchema = z.enum(['clean', 'changed', 'missing', 'unknown']);
export type WorktreeState = z.infer<typeof worktreeStateSchema>;

export const worktreeSchema = z.object({
  path: z.string(),
  main: z.boolean(),
  branch: z.string().nullable(),
  head: z.string().nullable(),
  locked: z.boolean(),
  state: worktreeStateSchema,
  changedFiles: z.number().int().nonnegative(),
  lastCommitAt: z.string().nullable(),
  createdAt: z.string().nullable(),
  sessionIds: z.array(z.string()),
});
export type Worktree = z.infer<typeof worktreeSchema>;

export const worktreesResponseSchema = z.object({
  available: z.boolean(),
  worktrees: z.array(worktreeSchema),
  canPrune: z.boolean(),
});
export type WorktreesResponse = z.infer<typeof worktreesResponseSchema>;

export const pruneActionSchema = z.enum(['remove', 'prune', 'keep']);
export type PruneAction = z.infer<typeof pruneActionSchema>;

export const pruneDecisionSchema = z.object({
  path: z.string(),
  branch: z.string().nullable(),
  head: z.string().nullable(),
  action: pruneActionSchema,
  reason: z.string(),
  backup: z.string().nullable(),
  archive: z.string().nullable(),
});
export type PruneDecision = z.infer<typeof pruneDecisionSchema>;

export const pruneResponseSchema = z.object({
  applied: z.boolean(),
  decisions: z.array(pruneDecisionSchema),
});
export type PruneResponse = z.infer<typeof pruneResponseSchema>;

export const applyPruneBodySchema = z.object({ paths: z.array(z.string().min(1)).min(1) });
export type ApplyPruneBody = z.infer<typeof applyPruneBodySchema>;

export const openSessionBodySchema = z.object({ worktree: z.string().min(1) });
export type OpenSessionBody = z.infer<typeof openSessionBodySchema>;

export const openSessionResponseSchema = z.object({ sessionId: z.string() });
export type OpenSessionResponse = z.infer<typeof openSessionResponseSchema>;

export const MAX_AGENTS_AT_ONCE = 64;
