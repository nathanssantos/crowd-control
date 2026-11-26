import { z } from 'zod';
import { connectedItemSchema, connectorSummarySchema, MAX_ITEM_KEY_LENGTH } from './sources.ts';

export const PLAN_DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const MAX_ITEMS_IN_A_DAY = 100;
export const LONGEST_PLAN_ESTIMATE_MINUTES = 60 * 80; // 4800 min

export const planDaySchema = z.string().regex(PLAN_DAY_PATTERN);
export const itemKeySchema = z.string().min(1).max(MAX_ITEM_KEY_LENGTH);

export const orderPlanDayBodySchema = z.object({
  day: planDaySchema.nullable(),
  itemKeys: z.array(itemKeySchema).max(MAX_ITEMS_IN_A_DAY),
});
export type OrderPlanDayBody = z.infer<typeof orderPlanDayBodySchema>;

export const estimatePlanItemBodySchema = z.object({
  itemKey: itemKeySchema,
  minutes: z.number().int().positive().max(LONGEST_PLAN_ESTIMATE_MINUTES).nullable(),
});
export type EstimatePlanItemBody = z.infer<typeof estimatePlanItemBodySchema>;

export const planStateSchema = z.object({
  days: z.record(z.string(), z.array(z.string())),
  estimates: z.record(z.string(), z.number()),
});
export type PlanState = z.infer<typeof planStateSchema>;

export const plannableItemSchema = connectedItemSchema.extend({
  workedMinutes: z.number(),
});
export type PlannableItem = z.infer<typeof plannableItemSchema>;

export const typicalWorkSchema = z.object({
  minutes: z.number(),
  measuredItems: z.number(),
});
export type TypicalWork = z.infer<typeof typicalWorkSchema>;

export const plannedProjectSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  connectors: z.array(connectorSummarySchema),
  typical: typicalWorkSchema.nullable(),
});
export type PlannedProject = z.infer<typeof plannedProjectSchema>;

export const planResponseSchema = z.object({
  plan: planStateSchema,
  items: z.array(plannableItemSchema),
  projects: z.array(plannedProjectSchema),
});
export type PlanResponse = z.infer<typeof planResponseSchema>;
