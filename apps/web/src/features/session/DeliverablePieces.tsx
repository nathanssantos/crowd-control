import type { Deliverable, DeliverableKind } from '@crowd-control/core';
import {
  DeliverableIcon,
  FileIcon,
  type IconProps,
  OutsideLinkIcon,
  ReviewIcon,
  TextLink,
  WebIcon,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../../messages.ts';
import { addressOf } from './deliverableWords.ts';

const KIND_ICONS: Record<DeliverableKind, (props: IconProps) => ReactNode> = {
  page: WebIcon,
  review: ReviewIcon,
  document: DeliverableIcon,
  file: FileIcon,
};

export function DeliverableKindIcon({ kind }: { kind: DeliverableKind }) {
  const Icon = KIND_ICONS[kind];
  return <Icon />;
}

export function DeliverableLink({ deliverable }: { deliverable: Deliverable }) {
  const address = addressOf(deliverable);
  if (address === 'not-safe') {
    return (
      <>
        <p className="font-mono text-xs break-all">{deliverable.url}</p>
        <p className="text-xs text-ink-muted">{messages.deliverables.unsafeLink}</p>
      </>
    );
  }
  const titled = deliverable.title !== '';
  return (
    <TextLink
      href={deliverable.url}
      target="_blank"
      rel="noopener noreferrer"
      className={titled ? 'self-start text-dense' : 'self-start font-mono text-xs break-all'}
    >
      {titled ? messages.deliverables.open(deliverable.title) : deliverable.url}
      <OutsideLinkIcon size="small" />
      <span className="sr-only">{messages.deliverables.opensInNewTab}</span>
    </TextLink>
  );
}
