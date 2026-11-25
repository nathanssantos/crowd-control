import {
  type Connector,
  type ConnectorContext,
  runSync,
  type SyncResult,
} from '@crowd-control/connector-kit';
import { createSkillsBridgeConnector } from '@crowd-control/connector-skills-bridge';
import {
  connectedItemKey,
  type ConnectedItem,
  type ConnectorSummary,
  type ProjectSources,
} from '@crowd-control/protocol';
import { queueSkillOf, type WorkReader } from './work.ts';
import type { SkillFolders } from './skill-files.ts';

export interface SourceRegistryOptions {
  connectors: Connector[];
  now: () => Date;
}

export interface SourceRegistry {
  latest: (projectId: string, projectPath: string) => ProjectSources;
  sync: (projectId: string, projectPath: string) => Promise<ProjectSources>;
}

interface Kept {
  result: SyncResult;
  syncedAt: string;
}

export function daemonConnectors(
  folders: SkillFolders,
  work: Pick<WorkReader, 'latest' | 'refresh'>,
): Connector[] {
  return [
    createSkillsBridgeConnector({
      appliesTo: (projectPath) => queueSkillOf(folders, projectPath) !== null,
      latest: (projectPath) => work.latest(projectPath).snapshot,
      collect: async (projectPath) => (await work.refresh(projectPath)).snapshot,
    }),
  ];
}

function withItemsOfFailedSources(read: SyncResult, before: SyncResult): SyncResult {
  const failed = new Set(
    Object.entries(read.states).flatMap(([source, state]) =>
      state.state === 'error' ? [source] : [],
    ),
  );
  if (failed.size === 0) return read;
  return {
    ...read,
    items: [
      ...read.items.filter((item) => !failed.has(item.source)),
      ...before.items.filter((item) => failed.has(item.source)),
    ],
  };
}

export function createSourceRegistry({ connectors, now }: SourceRegistryOptions): SourceRegistry {
  const kept = new Map<string, Kept>();
  const keyOf = (projectPath: string, connector: Connector) =>
    `${projectPath}\u0000${connector.manifest.id}`;

  function applying(projectPath: string): { connector: Connector; context: ConnectorContext }[] {
    const context = { projectPath, now };
    return connectors.flatMap((connector) =>
      connector.appliesTo(context) ? [{ connector, context }] : [],
    );
  }

  function summaryOf(
    projectId: string,
    entries: { connector: Connector; result: SyncResult | null; syncedAt: string | null }[],
  ): ProjectSources {
    const summaries: ConnectorSummary[] = entries.map(({ connector, result, syncedAt }) => ({
      id: connector.manifest.id,
      name: connector.manifest.name,
      capabilities: connector.manifest.capabilities,
      sources: connector.manifest.sources.map((source) => ({
        id: source.id,
        name: source.name,
        state: result?.states[source.id] ?? null,
      })),
      syncedAt,
    }));
    const items: ConnectedItem[] = entries.flatMap(({ connector, result }) =>
      (result?.items ?? []).map((item) => ({
        ...item,
        projectId,
        connector: connector.manifest.id,
        key: connectedItemKey(projectId, connector.manifest.id, item.id),
      })),
    );
    return { projectId, connectors: summaries, items };
  }

  return {
    latest(projectId, projectPath) {
      return summaryOf(
        projectId,
        applying(projectPath).map(({ connector, context }) => {
          const known = kept.get(keyOf(projectPath, connector));
          const result = known?.result ?? connector.latest(context);
          return { connector, result, syncedAt: known?.syncedAt ?? result?.readAt ?? null };
        }),
      );
    },

    async sync(projectId, projectPath) {
      const entries = await Promise.all(
        applying(projectPath).map(async ({ connector, context }) => {
          const key = keyOf(projectPath, connector);
          const before = kept.get(key)?.result ?? connector.latest(context);
          const read = await runSync(connector, context, before?.nextCursor ?? null);
          const result = before ? withItemsOfFailedSources(read, before) : read;
          const syncedAt = now().toISOString();
          kept.set(key, { result, syncedAt });
          return { connector, result, syncedAt };
        }),
      );
      return summaryOf(projectId, entries);
    },
  };
}
