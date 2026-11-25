import type { FinishedLoop } from '@crowd-control/protocol';
import { DoneIcon, OutsideLinkIcon, TextLink } from '@crowd-control/ui';
import { Link } from 'react-router';
import { formatFullDate } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';
import { loopPath } from '../loops/loopStatus.ts';

const words = messages.loops.finished;

export function LoopFinishedCard({ loop }: { loop: FinishedLoop }) {
  const endedAt = loop.endedAt === null ? null : formatFullDate(loop.endedAt);
  return (
    <div
      role="group"
      aria-label={words.cardName(loop.title)}
      className="flex max-w-reading flex-col gap-1.5 rounded-lg border border-line bg-surface p-3"
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold tracking-label text-success-ink uppercase">
        <DoneIcon />
        {words.kind}
      </p>
      <p className="text-sm font-medium wrap-break-word">{loop.title}</p>
      <p className="text-dense text-ink-muted tabular-nums">
        {[
          words.done(loop.counts.done),
          ...(loop.counts.dropped > 0 ? [words.dropped(loop.counts.dropped)] : []),
          ...(endedAt === null ? [] : [words.endedAt(endedAt)]),
        ].join(' · ')}
      </p>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-dense">
        {loop.reportUrl !== null && isExternalHref(loop.reportUrl) ? (
          <TextLink href={loop.reportUrl} target="_blank" rel="noopener noreferrer">
            {words.openReport}
            <OutsideLinkIcon size="small" />
            <span className="sr-only">{messages.deliverables.opensInNewTab}</span>
          </TextLink>
        ) : null}
        <TextLink asChild>
          <Link to={loopPath(loop.projectId, loop.scope)}>{words.seeLoop}</Link>
        </TextLink>
      </p>
    </div>
  );
}
