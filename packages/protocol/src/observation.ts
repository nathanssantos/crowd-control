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
