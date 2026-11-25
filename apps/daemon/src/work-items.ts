import { type Deliverable, sessionsCiting, type WorkspaceState } from '@crowd-control/core';
import type {
  BoardCard,
  CardMoved,
  CardReading,
  CardReference,
  MoveCardBody,
  MoveCheck,
  MoveOutcome,
  Review,
  WorkItem,
  WorkItemDetail,
  WorkSnapshot,
} from '@crowd-control/protocol';
import type { Board } from './board.ts';
import { NotFound } from './session-manager.ts';
import type { WorkReader } from './work.ts';

export interface SessionDeliverables {
  sessionId: string;
  deliverables: Deliverable[];
}

export interface WorkItemsManager {
  snapshot: () => Pick<WorkspaceState, 'requests'>;
  projectPath: (projectId: string) => string;
  deliverablesOf: (sessionIds: string[]) => SessionDeliverables[];
  recordCardMoved: (moved: CardMoved) => void;
}

export interface WorkItemsOptions {
  board: Pick<Board, 'read' | 'checkMove' | 'move'>;
  work: Pick<WorkReader, 'latest' | 'cardIsNow'>;
  manager: WorkItemsManager;
  now: () => Date;
}

export interface WorkItems {
  detail: (projectId: string, key: string) => Promise<WorkItemDetail>;
  checkMove: (projectId: string, key: string, move: MoveCardBody) => Promise<MoveCheck>;
  move: (projectId: string, key: string, move: MoveCardBody) => Promise<MoveOutcome>;
}

export function createWorkItems({ board, work, manager, now }: WorkItemsOptions): WorkItems {
  return {
    async detail(projectId, key) {
      const projectPath = manager.projectPath(projectId);
      const reading = await board.read(projectPath, key);
      const { snapshot } = work.latest(projectPath);
      const collected = snapshot?.items.find((item) => item.key === key) ?? null;
      const card = cardShown(reading, collected, snapshot);
      if (!card) throw new NotFound(reading.problem ?? `card ${key}`);
      const citing = sessionsCiting(manager.snapshot().requests, { projectId, key, url: card.url });
      return {
        card,
        readAt: reading.card ? now().toISOString() : (snapshot?.collectedAt ?? now().toISOString()),
        fromTheBoard: reading.card !== null,
        problem: reading.problem,
        reviews: reviewsOf(snapshot, key, reading),
        deliveries: reading.deliveries,
        deliverables: manager
          .deliverablesOf(citing.map(({ sessionId }) => sessionId))
          .flatMap(({ sessionId, deliverables }) =>
            deliverables.map(({ id, kind, title, url, path, note, at, updatedAt }) => ({
              sessionId,
              id,
              kind,
              title,
              url,
              path,
              note,
              at: updatedAt ?? at,
            })),
          ),
      };
    },

    async checkMove(projectId, key, move) {
      const projectPath = manager.projectPath(projectId);
      const check = await board.checkMove(projectPath, key, move);
      if (check.status !== null) work.cardIsNow(projectPath, key, check.status);
      return check;
    },

    async move(projectId, key, move) {
      const projectPath = manager.projectPath(projectId);
      const outcome = await board.move(projectPath, key, move);
      if (outcome.status !== null) work.cardIsNow(projectPath, key, outcome.status);
      if (outcome.state !== 'refused') {
        const { snapshot } = work.latest(projectPath);
        manager.recordCardMoved({
          projectId,
          key,
          title: snapshot?.items.find((item) => item.key === key)?.title ?? key,
          from: move.from,
          to: move.to,
          status: outcome.status,
          reached: outcome.state === 'moved',
        });
      }
      return outcome;
    },
  };
}

function cardShown(
  reading: CardReading,
  collected: WorkItem | null,
  snapshot: WorkSnapshot | null,
): BoardCard | null {
  const items = snapshot?.items ?? [];
  const read = reading.card;
  if (!read && !collected) return null;
  const key = read?.key ?? collected?.key ?? '';
  const parentKey = read?.parent?.key ?? collected?.parentKey ?? null;
  const collectedChildren = items.filter((item) => item.parentKey === key).map(referenceTo);
  return {
    key,
    title: read?.title || (collected?.title ?? ''),
    status: read?.status || (collected?.status ?? ''),
    url: read?.url ?? collected?.url ?? null,
    owner: read?.owner ?? null,
    type: read?.type ?? null,
    description: read?.description ?? null,
    parent: parentKey === null ? null : parentShown(parentKey, read?.parent ?? null, items),
    children: read && read.children.length > 0 ? read.children : collectedChildren,
  };
}

function parentShown(key: string, read: CardReference | null, items: WorkItem[]): CardReference {
  const collected = items.find((item) => item.key === key);
  return {
    key,
    title: read?.title ?? collected?.title ?? null,
    status: read?.status ?? collected?.status ?? null,
    url: read?.url ?? collected?.url ?? null,
  };
}

function referenceTo(item: WorkItem): CardReference {
  return { key: item.key, title: item.title, status: item.status, url: item.url };
}

function reviewsOf(snapshot: WorkSnapshot | null, key: string, reading: CardReading): Review[] {
  const registered = new Set(reading.deliveries.map((delivery) => delivery.review));
  return (snapshot?.reviews ?? []).filter(
    (review) => review.cardKeys?.includes(key) || registered.has(String(review.number)),
  );
}
