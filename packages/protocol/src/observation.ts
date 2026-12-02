import { z } from 'zod';

export const OBSERVATION_ROUTE = '/hooks/observation';
export const OBSERVATION_SECRET_HEADER = 'x-crowd-control-hook';
export const OBSERVATION_PID_HEADER = 'x-crowd-control-pid';
export const OBSERVATION_CONFIG_DIRECTORY_HEADER = 'x-crowd-control-config-dir';
export const OBSERVATION_TERM_PROGRAM_HEADER = 'x-crowd-control-term-program';
export const MANAGED_SESSION_VARIABLE = 'CROWD_CONTROL_MANAGED';
export const TERMINAL_SESSIONS_ROUTE = '/api/terminal-sessions';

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

export const PLAN_APPROVAL_TOOL = 'ExitPlanMode';
export const WAIT_KINDS = ['permission', 'question', 'plan', 'other'] as const;
export const waitKindSchema = z.enum(WAIT_KINDS);
export type WaitKind = z.infer<typeof waitKindSchema>;

export const WAIT_OUTCOMES = ['allowed', 'refused', 'left'] as const;
export const waitEndSchema = z.object({
  kind: waitKindSchema,
  outcome: z.enum(WAIT_OUTCOMES),
  at: z.string(),
});
export type WaitEnd = z.infer<typeof waitEndSchema>;

export function waitKindOf(wait: Pick<TerminalWait, 'kind' | 'toolName'>): WaitKind {
  if (wait.kind === 'permission' && wait.toolName === PLAN_APPROVAL_TOOL) return 'plan';
  return wait.kind;
}

export const terminalAgentSchema = z.object({
  id: z.string(),
  agentType: z.string().nullable(),
});
export type TerminalAgent = z.infer<typeof terminalAgentSchema>;

export const accountLeaveReasonSchema = z.enum([
  'session_near_limit',
  'weekly_limit',
  'usage_credits',
  'limit_reached',
]);
export type AccountLeaveReason = z.infer<typeof accountLeaveReasonSchema>;

export const terminalAccountChangeSchema = z.object({
  fromAccountId: z.string(),
  toAccountId: z.string(),
  reason: accountLeaveReasonSchema,
  at: z.string(),
});
export type TerminalAccountChange = z.infer<typeof terminalAccountChangeSchema>;

export const accountChangedBodySchema = terminalAccountChangeSchema
  .omit({ at: true })
  .extend({ fromAccountId: z.string().min(1), toAccountId: z.string().min(1) });
export type AccountChangedBody = z.infer<typeof accountChangedBodySchema>;

export const terminalSessionSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  directory: z.string(),
  title: z.string().nullable(),
  state: terminalStateSchema,
  waiting: terminalWaitSchema.nullable(),
  agents: z.array(terminalAgentSchema),
  startedAt: z.string(),
  lastActivityAt: z.string(),
  pid: z.number().int().positive().nullable().optional(),
  configDirectory: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  termProgram: z.string().nullable().optional(),
  accountChange: terminalAccountChangeSchema.nullable().optional(),
  waitEnded: waitEndSchema.nullable().optional(),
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
