import type { AttentionItem } from '@crowd-control/protocol';

export interface AttentionTarget {
  to: string;
  state: { attentionId: string };
}

export function attentionTarget(item: Pick<AttentionItem, 'id' | 'sessionId'>): AttentionTarget {
  return {
    to: `/sessions/${encodeURIComponent(item.sessionId)}`,
    state: { attentionId: item.id },
  };
}

export function wantedAttentionId(locationState: unknown): string | null {
  if (typeof locationState !== 'object' || locationState === null) return null;
  if (!('attentionId' in locationState)) return null;
  return typeof locationState.attentionId === 'string' ? locationState.attentionId : null;
}
