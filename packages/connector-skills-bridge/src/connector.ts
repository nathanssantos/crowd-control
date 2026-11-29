import type {
  Connector,
  ConnectorContext,
  ConnectorManifest,
  SyncResult,
} from '@crowd-control/connector-kit';
import type {
  Review,
  SourceItem,
  StatusCategory,
  WorkItem,
  WorkQueue,
  WorkSnapshot,
  WorkSourceState,
} from '@crowd-control/protocol';

export const SKILLS_BRIDGE_ID = 'skills-bridge';
export const TASKS_SOURCE = 'tasks';
export const CODE_SOURCE = 'code';
const SOURCE_WATCH_SECONDS = 60 * 10; // 600 s
const DRAFT = 'draft';
const OPEN = 'open';

export const SKILLS_BRIDGE_MANIFEST: ConnectorManifest = {
  id: SKILLS_BRIDGE_ID,
  name: 'Skills do projeto',
  sources: [
    { id: TASKS_SOURCE, name: 'Board' },
    { id: CODE_SOURCE, name: 'Revisões' },
  ],
  capabilities: ['read', 'move', 'log_time'],
  pollIntervalSeconds: SOURCE_WATCH_SECONDS,
};

const CATEGORY_OF_QUEUE: Record<WorkQueue, StatusCategory> = {
  todo: 'todo',
  in_flight: 'in_progress',
};

export interface SkillsBridgeDependencies {
  appliesTo: (projectPath: string) => boolean;
  collect: (projectPath: string) => Promise<WorkSnapshot | null>;
  latest: (projectPath: string) => WorkSnapshot | null;
}

export function cardItemId(key: string): string {
  return `${TASKS_SOURCE}:${key}`;
}

function cardItem(card: WorkItem): SourceItem {
  return {
    id: cardItemId(card.key),
    source: TASKS_SOURCE,
    kind: 'task',
    reference: card.key,
    title: card.title,
    url: card.url,
    status: { raw: card.status, category: CATEGORY_OF_QUEUE[card.queue] },
    parentId: card.parentKey === null ? null : cardItemId(card.parentKey),
    updatedAt: card.updatedOn,
    due: null,
    boardKey: card.key,
  };
}

function reviewItem(review: Review): SourceItem {
  return {
    id: `${CODE_SOURCE}:${review.repository}#${String(review.number)}`,
    source: CODE_SOURCE,
    kind: 'review',
    reference: `#${String(review.number)}`,
    title: review.title,
    url: review.url,
    status: { raw: review.draft === true ? DRAFT : OPEN, category: 'in_review' },
    parentId: null,
    updatedAt: null,
    due: null,
    boardKey: null,
  };
}

export function sourceItemsOf(snapshot: WorkSnapshot): SourceItem[] {
  return [...snapshot.items.map(cardItem), ...snapshot.reviews.map(reviewItem)];
}

const NOT_CONFIGURED: WorkSourceState = { state: 'not_configured' };

function resultOf({
  snapshot,
  before,
  now,
}: {
  snapshot: WorkSnapshot | null;
  before: WorkSnapshot | null;
  now: Date;
}): SyncResult {
  if (!snapshot) {
    return {
      states: { [TASKS_SOURCE]: NOT_CONFIGURED, [CODE_SOURCE]: NOT_CONFIGURED },
      items: [],
      removedIds: [],
      nextCursor: 'never-collected',
      readAt: now.toISOString(),
    };
  }
  const items = sourceItemsOf(snapshot);
  const present = new Set(items.map((item) => item.id));
  return {
    states: { [TASKS_SOURCE]: snapshot.sources.tasks, [CODE_SOURCE]: snapshot.sources.code },
    items,
    removedIds: before
      ? sourceItemsOf(before)
          .map((item) => item.id)
          .filter((id) => !present.has(id))
      : [],
    nextCursor: snapshot.collectedAt,
    readAt: snapshot.collectedAt,
  };
}

export function createSkillsBridgeConnector(dependencies: SkillsBridgeDependencies): Connector {
  return {
    manifest: SKILLS_BRIDGE_MANIFEST,
    appliesTo: (context: ConnectorContext) => dependencies.appliesTo(context.projectPath),
    latest: (context) => {
      const snapshot = dependencies.latest(context.projectPath);
      return snapshot ? resultOf({ snapshot, before: null, now: context.now() }) : null;
    },
    sync: async (context) => {
      const before = dependencies.latest(context.projectPath);
      const snapshot = await dependencies.collect(context.projectPath);
      return resultOf({ snapshot, before, now: context.now() });
    },
  };
}
