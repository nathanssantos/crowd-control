import { z } from 'zod';
import { reviewSchema } from './work.ts';

export const CARD_KEY_PATTERN = /^[a-z0-9][\w.-]{0,63}$/i;
export const MAX_COLUMN_LENGTH = 120;

export const columnClosedReasonSchema = z.enum(['final_status', 'past_the_last_of_ours']);
export type ColumnClosedReason = z.infer<typeof columnClosedReasonSchema>;

export const boardColumnSchema = z.object({
  name: z.string(),
  closed: columnClosedReasonSchema.nullable(),
});
export type BoardColumn = z.infer<typeof boardColumnSchema>;

export const boardMoverSchema = z.enum(['move', 'claim', 'none']);
export type BoardMover = z.infer<typeof boardMoverSchema>;

export const boardBlockSchema = z.enum([
  'provider_cannot_move',
  'no_write_secret',
  'board_not_configured',
]);
export type BoardBlock = z.infer<typeof boardBlockSchema>;

export const boardRulesSchema = z.object({
  columns: z.array(boardColumnSchema),
  mover: boardMoverSchema,
  claimPath: z.array(z.string()),
  blockedBy: boardBlockSchema.nullable(),
});
export type BoardRules = z.infer<typeof boardRulesSchema>;

export const boardRulesResponseSchema = z.object({
  available: z.boolean(),
  rules: boardRulesSchema.nullable(),
});
export type BoardRulesResponse = z.infer<typeof boardRulesResponseSchema>;

const columnNameSchema = z.string().min(1).max(MAX_COLUMN_LENGTH);

export const moveCardBodySchema = z.object({ from: columnNameSchema, to: columnNameSchema });
export type MoveCardBody = z.infer<typeof moveCardBodySchema>;

export const moveRefusalSchema = z.enum([
  'final_status',
  'past_the_last_of_ours',
  'outside_the_claim_path',
  'unknown_column',
  'already_there',
  'moved_meanwhile',
  'provider_cannot_move',
  'no_write_secret',
  'board_not_configured',
  'said_by_the_skill',
]);
export type MoveRefusal = z.infer<typeof moveRefusalSchema>;

const refusedMove = {
  state: z.literal('refused'),
  code: moveRefusalSchema,
  reason: z.string().nullable(),
  status: z.string().nullable(),
  needsFields: z.array(z.string()),
};

export const moveCheckSchema = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('allowed'),
    status: z.string(),
    nextStep: z.string().nullable(),
    checkedByTheSkill: z.boolean(),
    assignsToMe: z.boolean(),
  }),
  z.object(refusedMove),
]);
export type MoveCheck = z.infer<typeof moveCheckSchema>;

export const moveOutcomeSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('moved'), status: z.string(), steps: z.array(z.string()) }),
  z.object({
    state: z.literal('stopped'),
    status: z.string().nullable(),
    steps: z.array(z.string()),
    reason: z.string().nullable(),
    needsFields: z.array(z.string()),
  }),
  z.object(refusedMove),
]);
export type MoveOutcome = z.infer<typeof moveOutcomeSchema>;

export const cardReferenceSchema = z.object({
  key: z.string(),
  title: z.string().nullable(),
  status: z.string().nullable(),
  url: z.string().nullable(),
});
export type CardReference = z.infer<typeof cardReferenceSchema>;

export const boardCardSchema = z.object({
  key: z.string(),
  title: z.string(),
  status: z.string(),
  url: z.string().nullable(),
  owner: z.string().nullable(),
  type: z.string().nullable(),
  description: z.string().nullable(),
  parent: cardReferenceSchema.nullable(),
  children: z.array(cardReferenceSchema),
});
export type BoardCard = z.infer<typeof boardCardSchema>;

export const loggedHoursSchema = z.object({
  at: z.string().nullable(),
  hours: z.number(),
  description: z.string(),
});
export type LoggedHours = z.infer<typeof loggedHoursSchema>;

export const trackedHoursSchema = loggedHoursSchema.extend({ id: z.string().nullable() });
export type TrackedHours = z.infer<typeof trackedHoursSchema>;

export const registeredDeliverySchema = z.object({
  review: z.string(),
  stage: z.string().nullable(),
  branch: z.string().nullable(),
  hoursCard: z.string().nullable(),
  hours: z.array(loggedHoursSchema),
});
export type RegisteredDelivery = z.infer<typeof registeredDeliverySchema>;

export const cardReadingSchema = z.object({
  card: boardCardSchema.nullable(),
  problem: z.string().nullable(),
  deliveries: z.array(registeredDeliverySchema),
  hoursCard: z.string().nullable(),
});
export type CardReading = z.infer<typeof cardReadingSchema>;

export const deliveredByASessionSchema = z.object({
  sessionId: z.string(),
  id: z.string(),
  kind: z.enum(['page', 'review', 'document', 'file']),
  title: z.string(),
  url: z.string(),
  path: z.string().nullable(),
  note: z.string(),
  at: z.string(),
});
export type DeliveredByASession = z.infer<typeof deliveredByASessionSchema>;

export const workItemDetailSchema = z.object({
  card: boardCardSchema,
  readAt: z.string(),
  fromTheBoard: z.boolean(),
  problem: z.string().nullable(),
  reviews: z.array(reviewSchema),
  deliveries: z.array(registeredDeliverySchema),
  deliverables: z.array(deliveredByASessionSchema),
});
export type WorkItemDetail = z.infer<typeof workItemDetailSchema>;

export const workItemResponseSchema = z.object({ item: workItemDetailSchema });
export type WorkItemResponse = z.infer<typeof workItemResponseSchema>;

export const workItemHoursSchema = z.object({
  available: z.boolean(),
  card: z.string().nullable(),
  entries: z.array(trackedHoursSchema),
  totalHours: z.number(),
  canDelete: z.boolean(),
});
export type WorkItemHours = z.infer<typeof workItemHoursSchema>;

export const deliverySchema = z.object({
  review: z.string(),
  title: z.string().nullable(),
  url: z.string().nullable(),
  branch: z.string().nullable(),
  target: z.string().nullable(),
  stage: z.string(),
  turnOf: z.string().nullable(),
  missing: z.string().nullable(),
  actions: z.array(z.string()),
  pipeline: z.string().nullable(),
  behindBase: z.number().nullable(),
  tag: z.string().nullable(),
  card: z.string().nullable(),
  cardStatus: z.string().nullable(),
  cardShouldBe: z.string().nullable(),
  hoursLogged: z.number(),
  problem: z.string().nullable(),
});
export type Delivery = z.infer<typeof deliverySchema>;

export const deliveriesSnapshotSchema = z.object({
  measuredAt: z.string(),
  deliveries: z.array(deliverySchema),
  warnings: z.array(z.string()),
});
export type DeliveriesSnapshot = z.infer<typeof deliveriesSnapshotSchema>;

export const deliveriesResponseSchema = z.object({
  available: z.boolean(),
  snapshot: deliveriesSnapshotSchema.nullable(),
});
export type DeliveriesResponse = z.infer<typeof deliveriesResponseSchema>;

export const cardMovedSchema = z.object({
  projectId: z.string(),
  key: z.string(),
  title: z.string(),
  from: z.string(),
  to: z.string(),
  status: z.string().nullable(),
  reached: z.boolean(),
});
export type CardMoved = z.infer<typeof cardMovedSchema>;
