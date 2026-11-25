import { DELIVERED_FILE_ROUTE, HAND_OVER_TOOL } from '@crowd-control/protocol';

export type DeliverableKind = 'page' | 'review' | 'document' | 'file';

export interface Deliverable {
  id: string;
  kind: DeliverableKind;
  title: string;
  url: string;
  path: string | null;
  note: string;
  toolUseId: string;
  byMainAgent: boolean;
  at: string;
  updatedAt: string | null;
}

export interface FinishedTool {
  toolUseId: string;
  name: string;
  input: Record<string, unknown>;
  output: string;
  structured: Record<string, unknown> | null;
  byMainAgent: boolean;
  isError: boolean;
  at: string;
}

const REVIEW_COMMAND = /\b(?:gh\s+pr\s+create|glab\s+mr\s+create)\b/;
const REVIEW_URL = /https:\/\/[^\s"'<>]+\/(?:pull|merge_requests)\/\d+/;
const HANDED_KINDS: readonly DeliverableKind[] = ['page', 'review', 'document', 'file'];

export function deliverableFrom(tool: FinishedTool): Deliverable | null {
  if (tool.isError) return null;
  const made = { toolUseId: tool.toolUseId, byMainAgent: tool.byMainAgent, at: tool.at };
  if (tool.name === 'Artifact') {
    const url = stringField(tool.structured, 'url');
    if (!url) return null;
    return {
      ...made,
      id: tool.toolUseId,
      kind: 'page',
      title: stringField(tool.structured, 'title') ?? '',
      url,
      path: null,
      note: '',
      updatedAt: null,
    };
  }
  if (tool.name === 'Bash') {
    const command = stringField(tool.input, 'command');
    if (!command || !REVIEW_COMMAND.test(command)) return null;
    const url = REVIEW_URL.exec(tool.output)?.[0];
    if (!url) return null;
    return {
      ...made,
      id: tool.toolUseId,
      kind: 'review',
      title: '',
      url,
      path: null,
      note: '',
      updatedAt: null,
    };
  }
  if (tool.name === HAND_OVER_TOOL) return handedOver(tool);
  return null;
}

function handedOver(tool: FinishedTool): Deliverable | null {
  const path = stringField(tool.input, 'path');
  const url = stringField(tool.input, 'url');
  if ((path === null) === (url === null)) return null;
  const asked = stringField(tool.input, 'kind');
  const kind = HANDED_KINDS.find((known) => known === asked);
  return {
    id: tool.toolUseId,
    kind: path === null ? (kind ?? 'page') : 'file',
    title: stringField(tool.input, 'title') ?? '',
    url: url ?? `${DELIVERED_FILE_ROUTE}/${encodeURIComponent(tool.toolUseId)}`,
    path,
    note: stringField(tool.input, 'note') ?? '',
    toolUseId: tool.toolUseId,
    byMainAgent: tool.byMainAgent,
    at: tool.at,
    updatedAt: null,
  };
}

export interface Delivery {
  deliverables: Deliverable[];
  delivered: Deliverable;
  isUpdate: boolean;
}

export function withDeliverable(deliverables: Deliverable[], made: Deliverable): Delivery {
  const sameThing = (known: Deliverable) =>
    made.path === null ? known.path === null && known.url === made.url : known.path === made.path;
  const known = deliverables.find(sameThing);
  if (!known) return { deliverables: [...deliverables, made], delivered: made, isUpdate: false };
  const delivered: Deliverable = {
    ...known,
    title: made.title || known.title,
    note: made.note || known.note,
    url: made.url,
    toolUseId: made.toolUseId,
    byMainAgent: made.byMainAgent,
    updatedAt: made.at,
  };
  return {
    deliverables: deliverables.map((other) => (other === known ? delivered : other)),
    delivered,
    isUpdate: true,
  };
}

function stringField(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}
