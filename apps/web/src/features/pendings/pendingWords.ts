import type { PanelWaiting } from '@crowd-control/core';
import type { Pending } from '@crowd-control/protocol';
import { accountLabel } from '../accounts/accountWords.ts';
import { nameBesideTheKey } from '../loops/loopStatus.ts';
import { messages } from '../../messages.ts';

const words = messages.pendings;

export function pendingChip(pending: Pick<Pending, 'kind' | 'count'>): string {
  if (pending.kind === 'open_threads') return words.openThreads(pending.count ?? 1);
  return words.kinds[pending.kind];
}

export function pendingReference(pending: Pick<Pending, 'kind' | 'source' | 'reference'>): string {
  return pending.kind === 'source_failed' ? words.sources[pending.source] : pending.reference;
}

export function panelWaitingTitle(waiting: PanelWaiting): string {
  return waiting.kind === 'session_failed' ? waiting.title : accountLabel({ label: waiting.label });
}

export function pendingTitle(
  pending: Pick<Pending, 'kind' | 'reference' | 'title'>,
): string | null {
  return pending.kind === 'loop_paused'
    ? nameBesideTheKey({ scope: pending.reference, title: pending.title })
    : pending.title;
}

export function pendingRequest(
  pending: Pick<Pending, 'kind' | 'reference' | 'title' | 'url'>,
): string | null {
  const { reference, title } = pending;
  const url = pending.url ?? '';
  switch (pending.kind) {
    case 'review_requested':
      return words.requests.review_requested(reference, url);
    case 'open_threads':
      return words.requests.open_threads(reference, url);
    case 'changes_requested':
      return words.requests.changes_requested(reference, url);
    case 'pipeline_failed':
      return words.requests.pipeline_failed(reference, url);
    case 'conflicts':
      return words.requests.conflicts(reference, url);
    case 'ready_to_merge':
      return words.requests.ready_to_merge(reference, url);
    case 'card_rejected':
      return words.requests.card_rejected(reference, title, url);
    case 'card_to_move':
      return words.requests.card_to_move(reference, title);
    case 'loop_paused':
      return words.requests.loop_paused(reference);
    case 'source_failed':
      return null;
  }
}
