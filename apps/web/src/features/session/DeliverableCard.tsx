import type { Deliverable } from '@crowd-control/core';
import { messages } from '../../messages.ts';
import { DeliverableKindIcon, DeliverableLink } from './DeliverablePieces.tsx';
import { deliverableTitle, fileNameOf } from './deliverableWords.ts';

export interface DeliverableCardProps {
  deliverable: Deliverable;
  isUpdate: boolean;
}

export function DeliverableCard({ deliverable, isUpdate }: DeliverableCardProps) {
  const title = deliverableTitle(deliverable);
  const fileName = fileNameOf(deliverable);
  return (
    <div
      role="group"
      aria-label={messages.deliverables.cardName(title)}
      className="flex max-w-reading flex-col gap-1.5 rounded-lg border border-line bg-surface p-3"
    >
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs font-semibold tracking-label text-ink-muted uppercase">
        <DeliverableKindIcon kind={deliverable.kind} />
        {messages.deliverables.kinds[deliverable.kind]}
        {isUpdate ? (
          <span className="font-medium tracking-normal normal-case">
            · {messages.deliverables.updated}
          </span>
        ) : null}
      </p>
      {deliverable.title === '' ? null : (
        <p className="text-sm font-medium wrap-break-word">{deliverable.title}</p>
      )}
      {fileName === null ? null : <p className="font-mono text-xs break-all">{fileName}</p>}
      {deliverable.note === '' ? null : (
        <p className="text-dense wrap-break-word whitespace-pre-wrap text-ink-muted">
          {deliverable.note}
        </p>
      )}
      <DeliverableLink deliverable={deliverable} />
    </div>
  );
}
