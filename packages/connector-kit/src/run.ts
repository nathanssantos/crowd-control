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

export function failedResult(
  manifest: ConnectorManifest,
  message: string,
  cursor: SyncCursor | null,
  readAt: string,
): SyncResult {
  const failed: WorkSourceState = { state: 'error', message };
  return {
    states: Object.fromEntries(manifest.sources.map((source) => [source.id, failed])),
    items: [],
    removedIds: [],
    nextCursor: cursor ?? NO_CURSOR,
    readAt,
  };
}

export async function runSync(
  connector: Connector,
  context: ConnectorContext,
  cursor: SyncCursor | null,
): Promise<SyncResult> {
  let told: unknown;
  try {
    told = await connector.sync(context, cursor);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown failure';
    return failedResult(connector.manifest, reason, cursor, context.now().toISOString());
  }
  const parsed = syncResultSchema.safeParse(told);
  return parsed.success
    ? parsed.data
    : failedResult(connector.manifest, UNKNOWN_FORMAT, cursor, context.now().toISOString());
}
