import { z } from 'zod';

export const LIVE_QUERY_PARAMETER = 'live';

const liveScope = {
  sessionId: z.string(),
  agentToolUseId: z.string().nullable(),
};

export const liveTextSchema = z.object({
  live: z.literal('text'),
  ...liveScope,
  kind: z.enum(['text', 'thinking']),
  text: z.string(),
});
export type LiveText = z.infer<typeof liveTextSchema>;

export const engineActivitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('compacting'), phase: z.enum(['started', 'finished', 'failed']) }),
  z.object({ kind: z.literal('requesting') }),
  z.object({ kind: z.literal('thinking'), tokens: z.number() }),
  z.object({
    kind: z.literal('tool_progress'),
    toolUseId: z.string(),
    toolName: z.string(),
    elapsedSeconds: z.number(),
  }),
  z.object({
    kind: z.literal('api_retry'),
    attempt: z.number(),
    maxRetries: z.number(),
    retryDelayMs: z.number(),
    status: z.number().nullable(),
  }),
  z.object({
    kind: z.literal('hook'),
    phase: z.enum(['started', 'finished']),
    name: z.string(),
    event: z.string(),
    outcome: z.string().nullable(),
  }),
  z.object({ kind: z.literal('notification'), text: z.string(), priority: z.string() }),
  z.object({ kind: z.literal('idle') }),
]);
export type EngineActivity = z.infer<typeof engineActivitySchema>;

export const liveActivitySchema = z.object({
  live: z.literal('activity'),
  ...liveScope,
  activity: engineActivitySchema,
});
export type LiveActivity = z.infer<typeof liveActivitySchema>;

export const liveFrameSchema = z.discriminatedUnion('live', [liveTextSchema, liveActivitySchema]);
export type LiveFrame = z.infer<typeof liveFrameSchema>;

export function liveTextKey(live: Pick<LiveText, 'sessionId' | 'agentToolUseId' | 'kind'>): string {
  return `${live.sessionId}\u0000${live.agentToolUseId ?? ''}\u0000${live.kind}`;
}
