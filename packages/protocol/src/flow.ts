import { z } from 'zod';

export const flowNodeStateSchema = z.enum([
  'pending',
  'ready',
  'running',
  'waiting',
  'queued',
  'done',
  'failed',
  'blocked',
  'skipped',
]);
export type FlowNodeState = z.infer<typeof flowNodeStateSchema>;

export const flowNodeKindSchema = z.enum(['step', 'item', 'agent', 'skill', 'check', 'group']);
export type FlowNodeKind = z.infer<typeof flowNodeKindSchema>;

export const flowCertaintySchema = z.enum(['confirmed', 'assumed']);
export type FlowCertainty = z.infer<typeof flowCertaintySchema>;

export const flowNodeRefsSchema = z.object({
  agentId: z.string().optional(),
  toolUseId: z.string().optional(),
  taskId: z.string().optional(),
  itemNumber: z.string().optional(),
  messageId: z.string().optional(),
});
export type FlowNodeRefs = z.infer<typeof flowNodeRefsSchema>;

export const flowNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: flowNodeKindSchema,
  state: flowNodeStateSchema,
  certainty: flowCertaintySchema,
  parentId: z.string().nullable(),
  lane: z.string().nullable(),
  detail: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  refs: flowNodeRefsSchema,
});
export type FlowNode = z.infer<typeof flowNodeSchema>;

export const flowEdgeKindSchema = z.enum(['then', 'needs']);
export const flowEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  kind: flowEdgeKindSchema,
});
export type FlowEdge = z.infer<typeof flowEdgeSchema>;

export const flowSchema = z.object({
  id: z.string(),
  title: z.string(),
  nodes: z.array(flowNodeSchema),
  edges: z.array(flowEdgeSchema),
});
export type Flow = z.infer<typeof flowSchema>;

export const LOOP_LEDGER_SCHEMA_VERSION = 1;

export const loopLimitsSchema = z.object({
  devTotal: z.number().nullable(),
  devPerLane: z.number().nullable(),
  reviewers: z.number().nullable(),
});
export type LoopLimits = z.infer<typeof loopLimitsSchema>;

export const loopModeSchema = z.object({ name: z.string(), limits: loopLimitsSchema });
export type LoopMode = z.infer<typeof loopModeSchema>;

export const loopItemSchema = z.object({
  number: z.string(),
  title: z.string(),
  state: z.string(),
  lane: z.string(),
  deps: z.array(z.string()),
  badDeps: z.array(z.string()),
});
export type LoopItem = z.infer<typeof loopItemSchema>;

export const loopQuestionSchema = z.object({
  text: z.string(),
  pauseNote: z.boolean().optional(),
  blocking: z.boolean(),
  askedAt: z.string().nullable(),
  answeredAt: z.string().nullable(),
});
export type LoopQuestion = z.infer<typeof loopQuestionSchema>;

export const loopCountsSchema = z.object({
  done: z.number(),
  open: z.number(),
  inProgress: z.number(),
  blocked: z.number(),
  dropped: z.number(),
});
export type LoopCounts = z.infer<typeof loopCountsSchema>;

const loopHeader = {
  scope: z.string(),
  title: z.string(),
  status: z.string().nullable(),
  mode: z.string(),
  lastTick: z.string().nullable(),
  reportUrl: z.string().nullable(),
  liveTickSeconds: z.number().nullable().optional(),
};

export const finishedLoopSchema = z.object({
  projectId: z.string(),
  scope: z.string(),
  title: z.string(),
  reportUrl: z.string().nullable(),
  counts: loopCountsSchema,
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});
export type FinishedLoop = z.infer<typeof finishedLoopSchema>;

export const loopSummarySchema = z.object({
  ...loopHeader,
  updatedAt: z.string(),
  counts: loopCountsSchema,
});
export type LoopSummary = z.infer<typeof loopSummarySchema>;

export const loopLedgerSchema = z.object({
  schemaVersion: z.literal(LOOP_LEDGER_SCHEMA_VERSION),
  ...loopHeader,
  limits: loopLimitsSchema,
  modes: z.array(loopModeSchema).optional(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  items: z.array(loopItemSchema),
  ready: z.array(z.string()),
  stuck: z.record(z.string(), z.array(z.string())),
  unreadableLines: z.number(),
  questions: z.array(loopQuestionSchema),
});
export type LoopLedger = z.infer<typeof loopLedgerSchema>;

export const loopListingSchema = z.object({
  schemaVersion: z.literal(LOOP_LEDGER_SCHEMA_VERSION),
  loops: z.array(loopSummarySchema),
  unreadable: z.array(z.string()),
});
export type LoopListing = z.infer<typeof loopListingSchema>;

export const loopsResponseSchema = z.object({
  available: z.boolean(),
  loops: z.array(loopSummarySchema),
  unreadable: z.array(z.string()),
});
export type LoopsResponse = z.infer<typeof loopsResponseSchema>;

export const loopItemStateSchema = z.enum(['done', 'open', 'dropped']);
export type LoopItemState = z.infer<typeof loopItemStateSchema>;

export const markLoopItemBodySchema = z.object({ state: loopItemStateSchema });
export type MarkLoopItemBody = z.infer<typeof markLoopItemBodySchema>;

export const loopClosingSchema = z.enum(['done', 'paused']);
export type LoopClosing = z.infer<typeof loopClosingSchema>;

export const setLoopStatusBodySchema = z.object({ status: loopClosingSchema });
export type SetLoopStatusBody = z.infer<typeof setLoopStatusBodySchema>;

export const MAX_LOOP_QUESTION_LENGTH = 300;

export const pauseLoopBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(1)
    .max(MAX_LOOP_QUESTION_LENGTH)
    .regex(/^[^\r\n|]+$/),
});
export type PauseLoopBody = z.infer<typeof pauseLoopBodySchema>;

export const setLoopModeBodySchema = z.object({ mode: z.string().regex(/^[\w-]{1,40}$/) });
export type SetLoopModeBody = z.infer<typeof setLoopModeBodySchema>;

export const loopResponseSchema = z.object({ ledger: loopLedgerSchema });
export type LoopResponse = z.infer<typeof loopResponseSchema>;
