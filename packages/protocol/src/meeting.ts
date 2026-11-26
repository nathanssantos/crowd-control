import { z } from 'zod';
import { pendingKindSchema } from './work.ts';

export const movedFactSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('card_moved'),
    at: z.string(),
    projectId: z.string(),
    reference: z.string(),
    title: z.string(),
    from: z.string(),
    to: z.string(),
    reached: z.boolean(),
  }),
  z.object({
    kind: z.literal('request_finished'),
    at: z.string(),
    projectId: z.string(),
    sessionId: z.string(),
    title: z.string(),
  }),
  z.object({
    kind: z.literal('loop_finished'),
    at: z.string(),
    projectId: z.string(),
    title: z.string(),
    done: z.number(),
  }),
  z.object({
    kind: z.literal('hours_logged'),
    at: z.string(),
    projectId: z.string(),
    reference: z.string(),
    hours: z.number(),
  }),
]);
export type MovedFact = z.infer<typeof movedFactSchema>;

export const waitingKindSchema = z.union([
  pendingKindSchema,
  z.enum(['question', 'permission', 'review_waiting']),
]);
export type WaitingKind = z.infer<typeof waitingKindSchema>;

export const waitingFactSchema = z.object({
  projectId: z.string(),
  on: z.enum(['you', 'others']),
  kind: waitingKindSchema,
  reference: z.string(),
  title: z.string(),
  url: z.string().nullable(),
});
export type WaitingFact = z.infer<typeof waitingFactSchema>;

export const blockerKindSchema = z.enum([
  'pipeline_failed',
  'conflicts',
  'source_failed',
  'session_failed',
]);
export type BlockerKind = z.infer<typeof blockerKindSchema>;

export const blockerFactSchema = z.object({
  projectId: z.string(),
  kind: blockerKindSchema,
  reference: z.string(),
  title: z.string(),
  url: z.string().nullable(),
});
export type BlockerFact = z.infer<typeof blockerFactSchema>;

export const runningFactSchema = z.object({
  projectId: z.string(),
  sessionId: z.string(),
  title: z.string(),
});
export type RunningFact = z.infer<typeof runningFactSchema>;

export const meetingSummarySchema = z.object({
  since: z.string(),
  until: z.string(),
  projects: z.record(z.string(), z.string()),
  moved: z.array(movedFactSchema),
  waiting: z.array(waitingFactSchema),
  blockers: z.array(blockerFactSchema),
  running: z.array(runningFactSchema),
});
export type MeetingSummary = z.infer<typeof meetingSummarySchema>;
