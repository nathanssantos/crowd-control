import { z } from 'zod';
import { accountSwitchingSchema } from './accounts.ts';
import { MAX_AGENTS_AT_ONCE } from './fleet.ts';

export const PROTOCOL_VERSION = 1;

export const sessionStateSchema = z.enum(['working', 'waiting', 'idle', 'failed', 'stopped']);
export type SessionState = z.infer<typeof sessionStateSchema>;

export const requestStateSchema = z.enum([
  'queued',
  'running',
  'waiting',
  'done',
  'failed',
  'cancelled',
]);
export type RequestState = z.infer<typeof requestStateSchema>;

export const permissionModeSchema = z.enum(['default', 'acceptEdits', 'plan', 'auto']);
export type PermissionMode = z.infer<typeof permissionModeSchema>;

export const effortLevelSchema = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);
export type EffortLevel = z.infer<typeof effortLevelSchema>;

export const modelOptionSchema = z.object({
  value: z.string(),
  displayName: z.string(),
  description: z.string(),
  effortLevels: z.array(effortLevelSchema),
});
export type ModelOption = z.infer<typeof modelOptionSchema>;

export const loadedInstructionSchema = z.object({
  path: z.string(),
  scope: z.enum(['user', 'project', 'local', 'managed']),
  reason: z.string(),
});
export type LoadedInstruction = z.infer<typeof loadedInstructionSchema>;

export const agentTypeSchema = z.object({
  name: z.string(),
  description: z.string(),
  model: z.string().nullable(),
});
export type AgentType = z.infer<typeof agentTypeSchema>;

export const engineChoiceSchema = z.object({
  model: z.string().min(1).nullable(),
  effort: effortLevelSchema.nullable(),
});
export type EngineChoice = z.infer<typeof engineChoiceSchema>;

export const engineProfileNameSchema = z.enum(['complex', 'simple']);
export type EngineProfileName = z.infer<typeof engineProfileNameSchema>;

export const sessionProfileSchema = z.enum(['complex', 'simple', 'custom']);
export type SessionProfile = z.infer<typeof sessionProfileSchema>;

export const engineProfilesSchema = z.object({
  complex: engineChoiceSchema,
  simple: engineChoiceSchema,
});
export type EngineProfiles = z.infer<typeof engineProfilesSchema>;

export const DEFAULT_ENGINE_PROFILES: EngineProfiles = {
  complex: { model: 'opus', effort: 'high' },
  simple: { model: 'opus', effort: 'medium' },
};

export const interfaceModeSchema = z.enum(['full', 'guided']);
export type InterfaceMode = z.infer<typeof interfaceModeSchema>;

export const workspaceSettingsSchema = z.object({
  defaultPermissionMode: permissionModeSchema,
  alertsEnabled: z.boolean(),
  profiles: engineProfilesSchema.default(DEFAULT_ENGINE_PROFILES),
  defaultProfile: engineProfileNameSchema.default('complex'),
  accountSwitching: accountSwitchingSchema.optional(),
  sourceWatchMinutes: z.number().int().min(0).max(1440).optional(),
  interfaceMode: interfaceModeSchema.optional(),
  maxAgentsAtOnce: z.number().int().min(1).max(MAX_AGENTS_AT_ONCE).nullable().optional(),
  skillsPython: z.string().optional(),
  projectsFolder: z.string().optional(),
});
export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>;

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  defaultPermissionMode: 'default',
  alertsEnabled: true,
  profiles: DEFAULT_ENGINE_PROFILES,
  defaultProfile: 'complex',
};

export const attachmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  mediaType: z.string(),
  size: z.number().int().nonnegative(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  createdAt: z.string(),
});
export type Project = z.infer<typeof projectSchema>;

export const questionOptionSchema = z.object({
  label: z.string(),
  description: z.string().default(''),
});
export type QuestionOption = z.infer<typeof questionOptionSchema>;

export const questionSchema = z.object({
  question: z.string(),
  header: z.string().default(''),
  multiSelect: z.boolean().default(false),
  options: z.array(questionOptionSchema),
});
export type Question = z.infer<typeof questionSchema>;

export const agentIdentitySchema = z.object({
  agentId: z.string().nullable(),
  name: z.string().nullable(),
  agentType: z.string().nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
});
export type AgentIdentity = z.infer<typeof agentIdentitySchema>;

export const attentionKindSchema = z.enum(['permission', 'question']);

export const attentionOriginSchema = z.enum(['ask', 'auto_denied']);
export type AttentionOrigin = z.infer<typeof attentionOriginSchema>;
export type AttentionKind = z.infer<typeof attentionKindSchema>;

export const attentionItemSchema = z.object({
  id: z.string(),
  kind: attentionKindSchema,
  origin: attentionOriginSchema.optional(),
  sessionId: z.string(),
  projectId: z.string(),
  toolName: z.string(),
  toolUseId: z.string(),
  agentId: z.string().nullable(),
  asker: agentIdentitySchema,
  title: z.string(),
  description: z.string(),
  reason: z.string().nullable().optional(),
  input: z.record(z.string(), z.unknown()),
  questions: z.array(questionSchema),
  canRemember: z.boolean(),
  startsOnDecline: z.boolean(),
  createdAt: z.string(),
});
export type AttentionItem = z.infer<typeof attentionItemSchema>;

export const attentionResolutionSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('allow'),
    remember: z.boolean().default(false),
    answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])).default({}),
  }),
  z.object({
    decision: z.literal('deny'),
    message: z.string().default(''),
  }),
]);
export type AttentionResolution = z.infer<typeof attentionResolutionSchema>;

export const messagePrioritySchema = z.enum(['now', 'next', 'later']);
export type MessagePriority = z.infer<typeof messagePrioritySchema>;

export const requestTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('main') }),
  z.object({ kind: z.literal('new') }),
  z.object({ kind: z.literal('session'), sessionId: z.string() }),
]);
export type RequestTarget = z.infer<typeof requestTargetSchema>;

export const requestSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  sessionId: z.string(),
  text: z.string(),
  attachments: z.array(attachmentSchema),
  createdAt: z.string(),
});
export type Request = z.infer<typeof requestSchema>;

export const requestInLineSchema = z.object({
  messageId: z.string(),
  priority: messagePrioritySchema,
});
export type RequestInLine = z.infer<typeof requestInLineSchema>;

export const agentStatusSchema = z.enum(['running', 'completed', 'failed', 'stopped']);

const AGENT_TASK_TYPES: ReadonlySet<string> = new Set(['local_agent', 'remote_agent', 'workflow']);

export function isAgentTaskType(taskType: string | null | undefined): boolean {
  return taskType === null || taskType === undefined || AGENT_TASK_TYPES.has(taskType);
}

export const noticeLevelSchema = z.enum(['info', 'warning', 'error']);
export type NoticeLevel = z.infer<typeof noticeLevelSchema>;

export const noticeCodeSchema = z.enum([
  'model_fallback',
  'model_refusal',
  'memory_recalled',
  'compaction_failed',
  'command_output',
  'engine_message',
  'history_imported',
  'mode_not_applied',
  'accounts_exhausted',
]);
export type EngineNoticeCode = z.infer<typeof noticeCodeSchema>;

export const conversationSchema = z.object({
  claudeSessionId: z.string(),
  title: z.string(),
  firstPrompt: z.string(),
  lastModifiedAt: z.string(),
  createdAt: z.string().nullable(),
  gitBranch: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  recentlyActive: z.boolean(),
  adoptedSessionId: z.string().nullable(),
});
export type Conversation = z.infer<typeof conversationSchema>;
export type AgentStatus = z.infer<typeof agentStatusSchema>;

export const PANEL_TOOL_SERVER = 'crowd-control';
export const HAND_OVER_TOOL_NAME = 'deliver';
export const HAND_OVER_TOOL = `mcp__${PANEL_TOOL_SERVER}__${HAND_OVER_TOOL_NAME}`;
export const DELIVERED_FILE_ROUTE = '/api/deliverables';
export const ESTIMATE_TOOL_NAME = 'estimate';
export const ESTIMATE_TOOL = `mcp__${PANEL_TOOL_SERVER}__${ESTIMATE_TOOL_NAME}`;
export const LONGEST_ESTIMATE_MINUTES = 60 * 24 * 7; // 10080 min
