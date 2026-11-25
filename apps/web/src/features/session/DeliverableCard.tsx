import type { Deliverable } from '@crowd-control/core';
import { messages } from '../../messages.ts';
import { DeliverableFileName, DeliverableKindIcon, DeliverableLink } from './DeliverablePieces.tsx';
import { deliverableTitle } from './deliverableWords.ts';

const words = messages.deliverables;

export interface DeliverableCardProps {
  deliverable: Deliverable;
  isUpdate: boolean;
}

export function DeliverableCard({ deliverable, isUpdate }: DeliverableCardProps) {
  return (
    <div
      role="group"
      aria-label={words.cardName(deliverableTitle(deliverable))}
      className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-3"
    >
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
        <DeliverableKindIcon kind={deliverable.kind} />
        <span className="font-semibold tracking-label uppercase">
          {(isUpdate ? words.updatedKinds : words.kinds)[deliverable.kind]}
        </span>
        {deliverable.byMainAgent ? null : <span>· {words.bySubagent}</span>}
      </p>
      {deliverable.title === '' ? null : (
        <p className="text-sm font-semibold wrap-break-word">{deliverable.title}</p>
      )}
      <DeliverableFileName deliverable={deliverable} />
      {deliverable.note === '' ? null : (
        <p className="text-dense wrap-break-word whitespace-pre-wrap text-ink-muted">
          {deliverable.note}
        </p>
      )}
      <DeliverableLink deliverable={deliverable} />
    </div>
  );
}
