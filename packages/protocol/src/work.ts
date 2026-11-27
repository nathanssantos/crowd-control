import { z } from 'zod';

export const workQueueSchema = z.enum(['todo', 'in_flight']);
export type WorkQueue = z.infer<typeof workQueueSchema>;

export const workItemSchema = z.object({
  key: z.string(),
  title: z.string(),
  status: z.string(),
  url: z.string().nullable(),
  parentKey: z.string().nullable(),
  hasDescription: z.boolean().nullable(),
  updatedOn: z.string().nullable(),
  queue: workQueueSchema,
  pendingSubtasks: z.number(),
});
export type WorkItem = z.infer<typeof workItemSchema>;

export const reviewRoleSchema = z.enum(['mine', 'reviewer']);
export type ReviewRole = z.infer<typeof reviewRoleSchema>;

export const reviewSchema = z.object({
  repository: z.string(),
  number: z.number(),
  title: z.string(),
  branch: z.string().nullable(),
  url: z.string().nullable(),
  draft: z.boolean().nullable(),
  pipeline: z.string().nullable(),
  role: reviewRoleSchema,
  cardKeys: z.array(z.string()).optional(),
});
export type Review = z.infer<typeof reviewSchema>;

export const workSourceStateSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('ok') }),
  z.object({ state: z.literal('not_configured') }),
  z.object({ state: z.literal('error'), message: z.string() }),
]);
export type WorkSourceState = z.infer<typeof workSourceStateSchema>;

export const workSnapshotSchema = z.object({
  collectedAt: z.string(),
  board: z.object({ name: z.string().nullable(), columns: z.array(z.string()) }),
  items: z.array(workItemSchema),
  reviews: z.array(reviewSchema),
  sources: z.object({ tasks: workSourceStateSchema, code: workSourceStateSchema }),
  pendings: z.array(z.lazy(() => foundPendingSchema)).optional(),
});
export type WorkSnapshot = z.infer<typeof workSnapshotSchema>;

export const workResponseSchema = z.object({
  available: z.boolean(),
  snapshot: workSnapshotSchema.nullable(),
});
export type WorkResponse = z.infer<typeof workResponseSchema>;

export const setupReportSchema = z.object({
  checkedAt: z.string(),
  missingRequired: z.array(z.string()),
  missingOptional: z.array(z.string()),
  missingKeys: z.array(z.string()),
  presentKeys: z.array(z.string()),
  fixes: z.record(z.string(), z.string()),
  commands: z.record(z.string(), z.string()).optional(),
  codeHostLogin: z.string().nullable().optional(),
  keysFile: z.string().nullable(),
});
export type SetupReport = z.infer<typeof setupReportSchema>;

export const setupResponseSchema = z.object({
  available: z.boolean(),
  report: setupReportSchema.nullable(),
});
export type SetupResponse = z.infer<typeof setupResponseSchema>;

export const pendingKindSchema = z.enum([
  'review_requested',
  'open_threads',
  'changes_requested',
  'pipeline_failed',
  'conflicts',
  'ready_to_merge',
  'card_rejected',
  'card_to_move',
  'loop_paused',
  'loop_finished',
  'source_failed',
]);
export type PendingKind = z.infer<typeof pendingKindSchema>;

export const pendingSourceSchema = z.enum(['code', 'tasks', 'loops']);
export type PendingSource = z.infer<typeof pendingSourceSchema>;

export const pendingSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  source: pendingSourceSchema,
  kind: pendingKindSchema,
  reference: z.string(),
  title: z.string(),
  url: z.string().nullable(),
  count: z.number().nullable(),
  detail: z.string().nullable(),
  stale: z.boolean(),
});
export type Pending = z.infer<typeof pendingSchema>;

export const waitingItemBodySchema = z.object({ key: z.string().min(1) });
export type WaitingItemBody = z.infer<typeof waitingItemBodySchema>;

export const foundPendingSchema = pendingSchema.omit({ projectId: true, stale: true });
export type FoundPending = z.infer<typeof foundPendingSchema>;

export const DEFAULT_SOURCE_WATCH_MINUTES = 10;
