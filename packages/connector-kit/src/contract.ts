import {
  type ConnectorCapability,
  connectorCapabilitySchema,
  type SourceItem,
  sourceItemSchema,
  type WorkSourceState,
  workSourceStateSchema,
} from '@crowd-control/protocol';
import { z } from 'zod';

export const SHORTEST_POLL_SECONDS = 60;

export interface SourceDeclaration {
  id: string;
  name: string;
}

export interface ConnectorManifest {
  id: string;
  name: string;
  sources: SourceDeclaration[];
  capabilities: ConnectorCapability[];
  pollIntervalSeconds: number;
}

export interface ConnectorContext {
  projectPath: string;
  now: () => Date;
}

export type SyncCursor = string;

export interface SyncResult {
  states: Record<string, WorkSourceState>;
  items: SourceItem[];
  removedIds: string[];
  nextCursor: SyncCursor;
  readAt: string;
}

export interface Connector {
  manifest: ConnectorManifest;
  appliesTo: (context: ConnectorContext) => boolean;
  latest: (context: ConnectorContext) => SyncResult | null;
  sync: (context: ConnectorContext, cursor: SyncCursor | null) => Promise<SyncResult>;
}

export const manifestSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: z.string().min(1),
  sources: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })).min(1),
  capabilities: z.array(connectorCapabilitySchema).refine((list) => list.includes('read')),
  pollIntervalSeconds: z.number().int().min(SHORTEST_POLL_SECONDS),
});

export const syncResultSchema = z.object({
  states: z.record(z.string(), workSourceStateSchema),
  items: z.array(sourceItemSchema),
  removedIds: z.array(z.string()),
  nextCursor: z.string().min(1),
  readAt: z.string().min(1),
});
