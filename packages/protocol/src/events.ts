import { z } from 'zod';
import { accountSchema } from './accounts.ts';
import { assistantEventPayloadSchemas } from './assistant.ts';
import { assistantGateEventPayloadSchemas } from './assistant-gate.ts';
import { assistantServiceEventPayloadSchemas } from './assistant-service.ts';
import { finishedLoopSchema } from './flow.ts';
import { projectSchema, workspaceSettingsSchema } from './model.ts';
import { accountLeaveReasonSchema, terminalSessionSchema } from './observation.ts';
import { terminalEndSchema, terminalPurposeSchema } from './terminal.ts';
import { pendingSchema } from './work.ts';

export const WORKSPACE_STREAM = 'workspace';
export const TERMINALS_STREAM = 'terminals';
export const ASSISTANT_STREAM = 'assistant';

export const eventPayloadSchemas = {
  'project.registered': z.object({ project: projectSchema }),
  'project.removed': z.object({ projectId: z.string() }),
  'workspace.settings_changed': z.object({ settings: workspaceSettingsSchema }),

  'account.saved': z.object({ account: accountSchema }),
  'account.removed': z.object({ accountId: z.string() }),
  'accounts.ordered': z.object({ accountIds: z.array(z.string()) }),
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

  'pendings.changed': z.object({ projectId: z.string(), pendings: z.array(pendingSchema) }),
  'waiting.dismissed': z.object({ key: z.string(), signature: z.string() }),
  'waiting.restored': z.object({ key: z.string() }),
  'loop.finished': z.object({ loop: finishedLoopSchema }),
  'loop.changed': z.object({ projectId: z.string(), scope: z.string() }),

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

  'terminal.session_seen': z.object({ session: terminalSessionSchema }),
  'terminal.session_closed': z.object({ terminalId: z.string() }),
  'terminal.account_changed': z.object({
    terminalId: z.string(),
    fromAccountId: z.string(),
    toAccountId: z.string(),
    reason: accountLeaveReasonSchema,
  }),

  ...assistantEventPayloadSchemas,
  ...assistantGateEventPayloadSchemas,
  ...assistantServiceEventPayloadSchemas,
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
