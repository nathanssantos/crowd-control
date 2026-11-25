import type { Deliverable, DeliverableKind } from '@crowd-control/core';
import {
  DeliverableIcon,
  FileIcon,
  type IconProps,
  OutsideLinkIcon,
  ReviewIcon,
  TextLink,
  Tooltip,
  WebIcon,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../../messages.ts';
import { addressOf, fileNameOf } from './deliverableWords.ts';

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

export function DeliverableFileName({ deliverable }: { deliverable: Deliverable }) {
  const fileName = fileNameOf(deliverable);
  if (fileName === null) return null;
  return (
    <Tooltip content={deliverable.path}>
      <p className="self-start font-mono text-xs break-all">
        {fileName}
        <span className="sr-only">, {deliverable.path}</span>
      </p>
    </Tooltip>
  );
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
      className={titled ? 'self-start text-dense' : 'self-start text-dense break-all'}
    >
      {messages.deliverables.open(titled ? deliverable.title : deliverable.url)}
      <OutsideLinkIcon size="small" />
      <span className="sr-only">{messages.deliverables.opensInNewTab}</span>
    </TextLink>
  );
}
