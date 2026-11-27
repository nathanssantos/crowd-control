import { z } from 'zod';

export const sourceItemKindSchema = z.enum(['task', 'epic', 'review', 'mention', 'pipeline']);
export type SourceItemKind = z.infer<typeof sourceItemKindSchema>;

export const statusCategorySchema = z.enum(['todo', 'in_progress', 'in_review', 'done']);
export type StatusCategory = z.infer<typeof statusCategorySchema>;

export const sourceItemSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  kind: sourceItemKindSchema,
  reference: z.string(),
  title: z.string(),
  url: z.string().nullable(),
  status: z.object({ raw: z.string(), category: statusCategorySchema }),
  parentId: z.string().nullable(),
  updatedAt: z.string().nullable(),
  due: z.string().nullable(),
  boardKey: z.string().nullable(),
});
export type SourceItem = z.infer<typeof sourceItemSchema>;

export const connectorCapabilitySchema = z.enum(['read', 'move', 'log_time']);
export type ConnectorCapability = z.infer<typeof connectorCapabilitySchema>;
