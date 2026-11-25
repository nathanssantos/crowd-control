import type { FinishedLoop } from '@crowd-control/protocol';
import { Button, LoopFinishedIcon, OutsideLinkIcon } from '@crowd-control/ui';
import { Link } from 'react-router';
import { formatDuration } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';
import { loopPath } from '../loops/loopStatus.ts';

const words = messages.loops.finished;

function timeTaken({ startedAt, endedAt }: FinishedLoop): string | null {
  const elapsed = Date.parse(endedAt ?? '') - Date.parse(startedAt ?? '');
  return Number.isNaN(elapsed) || elapsed < 0 ? null : formatDuration(elapsed);
}

function outcomeOf(loop: FinishedLoop): string {
  const { done, dropped, open, inProgress, blocked } = loop.counts;
  const left = open + inProgress + blocked;
  const taken = timeTaken(loop);
  return [
    words.done(done),
    ...(dropped > 0 ? [words.dropped(dropped)] : []),
    ...(left > 0 ? [words.open(left)] : []),
    ...(taken === null ? [] : [words.took(taken)]),
  ].join(' · ');
}

function ReportLink({ reportUrl }: { reportUrl: string | null }) {
  if (reportUrl === null) {
    return <span className="text-dense text-ink-muted">{words.noReport}</span>;
  }
  if (!isExternalHref(reportUrl)) return null;
  return (
    <Button asChild variant="primary" size="sm">
      <a href={reportUrl} target="_blank" rel="noopener noreferrer">
        {words.openReport}
        <OutsideLinkIcon size="small" />
        <span className="sr-only">{messages.deliverables.opensInNewTab}</span>
      </a>
    </Button>
  );
}

export function LoopFinishedCard({ loop }: { loop: FinishedLoop }) {
  return (
    <div
      role="group"
      aria-label={words.cardName(loop.title)}
      className="relative flex flex-col gap-1.5 overflow-hidden rounded-lg border border-line bg-surface p-3 pl-4"
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-success" />
      <p className="flex items-center gap-1.5 text-xs font-semibold tracking-label text-success-ink uppercase">
        <LoopFinishedIcon active />
        {words.kind}
      </p>
      <p className="text-sm font-semibold wrap-break-word">{loop.title}</p>
      <p className="text-dense text-ink-muted tabular-nums">{outcomeOf(loop)}</p>
      <p className="flex flex-wrap items-center gap-2 pt-1">
        <ReportLink reportUrl={loop.reportUrl} />
        <Button asChild size="sm">
          <Link to={loopPath(loop.projectId, loop.scope)}>{words.seeLoop}</Link>
        </Button>
      </p>
    </div>
  );
}
