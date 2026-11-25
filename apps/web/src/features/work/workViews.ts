import type { WorkItem, WorkSnapshot } from '@crowd-control/protocol';
import { messages } from '../../messages.ts';

export type WorkPresentation = 'board' | 'list';

const STORAGE_KEY = 'crowd-control:work-presentation';

export function isWorkPresentation(value: unknown): value is WorkPresentation {
  return value === 'board' || value === 'list';
}

export function readWorkPresentation(): WorkPresentation | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isWorkPresentation(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function rememberWorkPresentation(presentation: WorkPresentation): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, presentation);
  } catch {
    return;
  }
}

const OTHERS_COLUMN_ID = '\u0000others';

export interface BoardColumn {
  id: string;
  name: string;
  items: WorkItem[];
}

export function boardColumns(snapshot: Pick<WorkSnapshot, 'board' | 'items'>): BoardColumn[] {
  const known = snapshot.board.columns;
  const columns = known.map((name) => ({
    id: name,
    name,
    items: snapshot.items.filter((item) => item.status === name),
  }));
  const others = snapshot.items.filter((item) => !known.includes(item.status));
  return others.length === 0
    ? columns
    : [...columns, { id: OTHERS_COLUMN_ID, name: messages.work.others, items: others }];
}

export function inBoardOrder(snapshot: Pick<WorkSnapshot, 'board' | 'items'>): WorkItem[] {
  return boardColumns(snapshot).flatMap((column) => column.items);
}

export function workPath(): string {
  return '/work';
}

export function workItemPath(projectId: string, key: string): string {
  return `/projects/${encodeURIComponent(projectId)}/work/${encodeURIComponent(key)}`;
}

export function workItemQueryKey(projectId: string, key: string): string[] {
  return ['work-item', projectId, key];
}

export function workQueryKey(projectId: string): string[] {
  return ['work', projectId];
}
