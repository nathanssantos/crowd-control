import type { Deliverable } from '@crowd-control/core';
import { DELIVERED_FILE_ROUTE } from '@crowd-control/protocol';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';

const PATH_SEPARATOR = /[\\/]/u;

export function deliverableTitle(deliverable: Deliverable): string {
  return deliverable.title === ''
    ? messages.deliverables.kinds[deliverable.kind]
    : deliverable.title;
}

export function fileNameOf(deliverable: Deliverable): string | null {
  if (deliverable.path === null) return null;
  return deliverable.path.split(PATH_SEPARATOR).filter(Boolean).at(-1) ?? null;
}

export type DeliverableAddress = 'outside' | 'served-by-the-panel' | 'not-safe';

export function addressOf(deliverable: Deliverable): DeliverableAddress {
  if (deliverable.url.startsWith(`${DELIVERED_FILE_ROUTE}/`)) return 'served-by-the-panel';
  return isExternalHref(deliverable.url) ? 'outside' : 'not-safe';
}
