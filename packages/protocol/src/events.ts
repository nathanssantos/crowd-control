import { z } from 'zod';
import { accountSchema, accountSwitchReasonSchema } from './accounts.ts';
import { heavyWorkSchema, terminalSessionSchema } from './fleet.ts';
import { cardMovedSchema } from './board.ts';
import { finishedLoopSchema } from './flow.ts';
import { hoursDeletedEventSchema, hoursLoggedEventSchema } from './hours.ts';
import { estimatePlanItemBodySchema, orderPlanDayBodySchema } from './plan.ts';
import { triageFinishedSchema } from './triage.ts';
import { pendingSchema } from './work.ts';
import { terminalEndSchema, terminalPurposeSchema } from './terminal.ts';
import {
  agentStatusSchema,
  agentTypeSchema,
  effortLevelSchema,
  loadedInstructionSchema,
  modelOptionSchema,
  attachmentSchema,
  attentionItemSchema,
  attentionResolutionSchema,
  noticeCodeSchema,
  noticeLevelSchema,
  permissionModeSchema,
  projectSchema,
  requestInLineSchema,
  requestSchema,
  requestStateSchema,
  sessionProfileSchema,
  sessionStateSchema,
  workspaceSettingsSchema,
} from './model.ts';

export const WORKSPACE_STREAM = 'workspace';
export const TERMINALS_STREAM = 'terminals';
export const INTERRUPTED_OUTCOME = 'interrupted';
export const USAGE_LIMIT_OUTCOME = 'usage_limit';

export function sessionStream(sessionId: string): string {
  return `session:${sessionId}`;
}

const sessionScoped = { sessionId: z.string() };

export const eventPayloadSchemas = {
  'project.registered': z.object({ project: projectSchema }),
  'project.removed': z.object({ projectId: z.string() }),

  'account.saved': z.object({ account: accountSchema }),
  'account.removed': z.object({ accountId: z.string() }),
  'accounts.ordered': z.object({ accountIds: z.array(z.string()) }),

  'pendings.changed': z.object({ projectId: z.string(), pendings: z.array(pendingSchema) }),
  'board.card_moved': cardMovedSchema,
  'waiting.dismissed': z.object({ key: z.string(), signature: z.string() }),
  'waiting.restored': z.object({ key: z.string() }),
  'plan.day_ordered': orderPlanDayBodySchema,
  'plan.estimated': estimatePlanItemBodySchema,
  'hours.logged': hoursLoggedEventSchema,
  'hours.deleted': hoursDeletedEventSchema,
  'triage.finished': triageFinishedSchema,

  'terminal.opened': z.object({
    terminalId: z.string(),
    purpose: terminalPurposeSchema,
    command: z.string(),
    directory: z.string(),
  }),
  'terminal.closed': z.object({
    terminalId: z.string(),
    end: terminalEndSchema,
    exitCode: z.number().nullable(),
  }),
  'setup.saved': z.object({
    projectId: z.string(),
    what: z.enum(['key', 'identity', 'note']),
    name: z.string(),
    file: z.string(),
  }),

  'request.created': z.object({ request: requestSchema, inLine: requestInLineSchema.optional() }),
  'request.state_changed': z.object({ requestId: z.string(), state: requestStateSchema }),

  'session.started': z.object({
    ...sessionScoped,
    projectId: z.string(),
    title: z.string(),
    main: z.boolean(),
    startedAt: z.string(),
    claudeSessionId: z.string().nullable().optional(),
    forkOnResume: z.boolean().optional(),
    directory: z.string().optional(),
  }),
  'session.initialized': z.object({
    ...sessionScoped,
    claudeSessionId: z.string(),
    claudeCodeVersion: z.string(),
    model: z.string(),
    effort: z.string().nullable(),
    permissionMode: z.string(),
    cwd: z.string(),
    authentication: z.string(),
    skills: z.array(z.string()),
    slashCommands: z.array(z.string()),
    agents: z.array(z.string()),
    mcpServers: z.array(z.object({ name: z.string(), status: z.string() })),
  }),
  'session.state_changed': z.object({ ...sessionScoped, state: sessionStateSchema }),
  'session.permission_mode_changed': z.object({ ...sessionScoped, mode: permissionModeSchema }),
  'session.engine_chosen': z.object({
    ...sessionScoped,
    profile: sessionProfileSchema,
    model: z.string().nullable(),
    effort: effortLevelSchema.nullable(),
  }),
  'session.instructions_loaded': z.object({
    ...sessionScoped,
    instruction: loadedInstructionSchema,
  }),
  'session.capabilities': z.object({
    ...sessionScoped,
    models: z.array(modelOptionSchema),
    agentTypes: z.array(agentTypeSchema),
  }),
  'session.failed': z.object({ ...sessionScoped, message: z.string() }),
  'session.context_compacted': z.object({ ...sessionScoped, trigger: z.string() }),
  'session.notice': z.object({
    ...sessionScoped,
    code: noticeCodeSchema,
    level: noticeLevelSchema,
    text: z.string(),
  }),
  'workspace.settings_changed': z.object({ settings: workspaceSettingsSchema }),

  'message.user': z.object({
    ...sessionScoped,
    messageId: z.string(),
    requestId: z.string().nullable(),
    text: z.string(),
    attachments: z.array(attachmentSchema),
  }),
  'message.assistant': z.object({
    ...sessionScoped,
    messageId: z.string(),
    agentToolUseId: z.string().nullable(),
    kind: z.enum(['text', 'thinking']),
    text: z.string(),
  }),

  'tool.started': z.object({
    ...sessionScoped,
    toolUseId: z.string(),
    agentToolUseId: z.string().nullable(),
    name: z.string(),
    input: z.record(z.string(), z.unknown()),
  }),
  'tool.finished': z.object({
    ...sessionScoped,
    toolUseId: z.string(),
    isError: z.boolean(),
    output: z.string(),
    truncated: z.boolean(),
    structured: z.record(z.string(), z.unknown()).nullable(),
  }),

  'agent.spawned': z.object({
    ...sessionScoped,
    agentId: z.string(),
    toolUseId: z.string().nullable(),
    parentAgentId: z.string().nullable(),
    name: z.string().nullable(),
    description: z.string(),
    agentType: z.string().nullable(),
    taskType: z.string().nullable(),
    requestedModel: z.string().nullable(),
    requestedEffort: z.string().nullable(),
    background: z.boolean(),
  }),
  'agent.observed': z.object({
    ...sessionScoped,
    agentId: z.string().nullable(),
    agentToolUseId: z.string().nullable(),
    model: z.string().nullable(),
    effort: z.string().nullable(),
    agentType: z.string().nullable().optional(),
  }),
  'session.estimated': z.object({
    ...sessionScoped,
    minutes: z.number().positive(),
    note: z.string(),
  }),
  'loop.finished': z.object({
    ...sessionScoped,
    loop: finishedLoopSchema,
  }),
  'agent.progress': z.object({
    ...sessionScoped,
    agentId: z.string(),
    totalTokens: z.number(),
    toolUses: z.number(),
    durationMs: z.number(),
    lastToolName: z.string().nullable(),
    summary: z.string().nullable(),
  }),
  'agent.finished': z.object({
    ...sessionScoped,
    agentId: z.string(),
    status: agentStatusSchema,
    summary: z.string(),
  }),

  'background.started': z.object({
    ...sessionScoped,
    taskId: z.string(),
    toolUseId: z.string().nullable(),
    description: z.string(),
    taskType: z.string().nullable(),
  }),
  'background.finished': z.object({
    ...sessionScoped,
    taskId: z.string(),
    status: agentStatusSchema,
    summary: z.string(),
    processEnded: z.boolean().optional(),
  }),
  'session.reopened': z.object({ ...sessionScoped }),

  'heavy.queued': heavyWorkSchema,
  'heavy.started': heavyWorkSchema,
  'heavy.finished': z.object({ ...sessionScoped, toolUseId: z.string() }),

  'terminal.session_seen': z.object({ session: terminalSessionSchema }),
  'terminal.session_closed': z.object({ terminalId: z.string() }),

  'attention.raised': z.object({ item: attentionItemSchema }),
  'attention.resolved': z.object({
    attentionId: z.string(),
    sessionId: z.string(),
    resolution: attentionResolutionSchema.nullable(),
    reason: z.enum(['answered', 'aborted', 'session_ended']),
  }),

  'turn.finished': z.object({
    ...sessionScoped,
    outcome: z.string(),
    isError: z.boolean(),
    result: z.string(),
    costUsd: z.number(),
    durationMs: z.number(),
    turns: z.number(),
    inputTokens: z.number(),
    outputTokens: z.number(),
    answeredMessageIds: z.array(z.string()).optional(),
    limitReached: z.boolean().optional(),
  }),

  'account.usage_read': z.object({
    accountId: z.string(),
    windows: z.array(
      z.object({
        limitType: z.string(),
        label: z.string().nullable(),
        utilization: z.number(),
        resetsAt: z.string().nullable(),
      }),
    ),
  }),

  'usage.rate_limited': z.object({
    ...sessionScoped,
    status: z.string(),
    resetsAt: z.string().nullable(),
    limitType: z.string().nullable().optional(),
    utilization: z.number().nullable().optional(),
    usingOverage: z.boolean().optional(),
    accountId: z.string().optional(),
  }),
  'session.account_changed': z.object({
    ...sessionScoped,
    accountId: z.string(),
    previousAccountId: z.string().nullable(),
    reason: accountSwitchReasonSchema,
    limitType: z.string().nullable(),
    resetsAt: z.string().nullable(),
  }),
} as const;

export type EventType = keyof typeof eventPayloadSchemas;
export type EventPayload<T extends EventType> = z.infer<(typeof eventPayloadSchemas)[T]>;

export type DomainEvent = {
  [T in EventType]: { type: T; payload: EventPayload<T> };
}[EventType];

export type EventEnvelope = DomainEvent & {
  id: number;
  at: string;
  stream: string;
};

export const eventTypes = Object.keys(eventPayloadSchemas) as EventType[];

const envelopeBaseSchema = z.object({
  id: z.number().int().positive(),
  at: z.string(),
  stream: z.string(),
  type: z.string(),
  payload: z.unknown(),
});

export function parseEnvelope(raw: unknown): EventEnvelope {
  const base = envelopeBaseSchema.parse(raw);
  if (!isEventType(base.type)) {
    throw new Error(`unknown event type: ${base.type}`);
  }
  const payload = eventPayloadSchemas[base.type].parse(base.payload);
  return {
    id: base.id,
    at: base.at,
    stream: base.stream,
    type: base.type,
    payload,
  } as EventEnvelope;
}

export function isEventType(value: string): value is EventType {
  return Object.hasOwn(eventPayloadSchemas, value);
}
