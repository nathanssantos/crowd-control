import type { WorkSourceState } from '@crowd-control/protocol';
import {
  type Connector,
  type ConnectorContext,
  type ConnectorManifest,
  type SyncCursor,
  type SyncResult,
  syncResultSchema,
} from './contract.ts';

export const UNKNOWN_FORMAT = 'The source answered in a format the panel does not know.';
const NO_CURSOR = 'none';

export interface FailedRead {
  manifest: ConnectorManifest;
  message: string;
  cursor: SyncCursor | null;
  readAt: string;
}

export function failedResult({ manifest, message, cursor, readAt }: FailedRead): SyncResult {
  const failed: WorkSourceState = { state: 'error', message };
  return {
    states: Object.fromEntries(manifest.sources.map((source) => [source.id, failed])),
    items: [],
    removedIds: [],
    nextCursor: cursor ?? NO_CURSOR,
    readAt,
  };
}

export interface SyncRequest {
  connector: Connector;
  context: ConnectorContext;
  cursor: SyncCursor | null;
}

export async function runSync({ connector, context, cursor }: SyncRequest): Promise<SyncResult> {
  let told: unknown;
  try {
    told = await connector.sync(context, cursor);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown failure';
    return failedResult({
      manifest: connector.manifest,
      message: reason,
      cursor,
      readAt: context.now().toISOString(),
    });
  }
  const parsed = syncResultSchema.safeParse(told);
  return parsed.success
    ? parsed.data
    : failedResult({
        manifest: connector.manifest,
        message: UNKNOWN_FORMAT,
        cursor,
        readAt: context.now().toISOString(),
      });
}
