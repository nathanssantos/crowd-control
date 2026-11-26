import { z } from 'zod';
import { workSourceStateSchema } from './work.ts';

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

export const connectedSourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  state: workSourceStateSchema.nullable(),
});
export type ConnectedSource = z.infer<typeof connectedSourceSchema>;

export const connectorSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  capabilities: z.array(connectorCapabilitySchema),
  sources: z.array(connectedSourceSchema),
  syncedAt: z.string().nullable(),
});
export type ConnectorSummary = z.infer<typeof connectorSummarySchema>;

export const connectedItemSchema = sourceItemSchema.extend({
  projectId: z.string(),
  connector: z.string(),
  key: z.string(),
});
export type ConnectedItem = z.infer<typeof connectedItemSchema>;

export const projectSourcesSchema = z.object({
  projectId: z.string(),
  connectors: z.array(connectorSummarySchema),
  items: z.array(connectedItemSchema),
});
export type ProjectSources = z.infer<typeof projectSourcesSchema>;

export const MAX_ITEM_KEY_LENGTH = 400;

export function connectedItemKey(projectId: string, connector: string, itemId: string): string {
  return `${projectId}/${connector}/${itemId}`;
}
