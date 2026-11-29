import { loopsInOrder, loopStatus } from '@crowd-control/core';
import type { LoopsResponse, LoopSummary } from '@crowd-control/protocol';
import {
  Badge,
  Banner,
  Checkbox,
  cx,
  DeliverableIcon,
  DoneIcon,
  EmptyState,
  FOCUS_RING,
  IconButton,
  LoopIcon,
  Menu,
  MenuItem,
  MoreIcon,
  RefreshIcon,
  SkeletonRows,
  TextLink,
  WarningIcon,
} from '@crowd-control/ui';
import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatRelativeTime } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { UnknownProject } from '../projects/UnknownProject.tsx';
import { useRouteProject } from '../projects/useRouteProject.ts';
import { ConcludeLoopDialog } from './ConcludeLoopDialog.tsx';
import { loopPath, LOOPS_REFRESH_MS, loopsQueryKey, nameBesideTheKey } from './loopStatus.ts';
import { LoopStatusChip } from './LoopStatusChip.tsx';
import { type LoopActions, useLoopActions } from './useLoopActions.ts';

interface LoopRowProps {
  projectId: string;
  loop: LoopSummary;
  now: number;
  onConclude: (loop: LoopSummary) => void;
}

function LoopRowLink({ projectId, loop, now }: Omit<LoopRowProps, 'onConclude'>) {
  const name = nameBesideTheKey(loop);
  const updated = formatRelativeTime(loop.updatedAt, now);
  return (
    <Link
      to={loopPath(projectId, loop.scope)}
      className={cx(
        'flex flex-col gap-1.5 rounded-lg p-4 pr-12 transition-colors duration-150 hover:bg-raised',
        FOCUS_RING,
      )}
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex min-w-0 flex-1 basis-40 flex-col">
          {name === null ? null : (
            <span className="font-mono text-xs text-ink-muted">{loop.scope}</span>
          )}
          <span className="text-dense font-medium wrap-break-word">{name ?? loop.scope}</span>
        </span>
        <LoopStatusChip loop={loop} now={now} />
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
        <Badge>{messages.loops.mode(loop.mode)}</Badge>
        <span>{messages.loops.counts(loop.counts)}</span>
        {updated === null ? null : <span>{messages.loops.updated(updated)}</span>}
      </span>
    </Link>
  );
}

interface LoopRowMenuProps {
  loop: LoopSummary;
  done: boolean;
  actions: LoopActions;
  onConclude: (loop: LoopSummary) => void;
}

function LoopRowMenu({ loop, done, actions, onConclude }: LoopRowMenuProps) {
  return (
    <Menu
      heading={loop.title}
      trigger={
        <IconButton
          label={messages.loops.rowMenu(loop.title)}
          tooltip={false}
          className="absolute top-2 right-2"
        >
          <MoreIcon size="button" />
        </IconButton>
      }
    >
      {done ? (
        <MenuItem
          title={messages.loops.reopen}
          leading={<RefreshIcon />}
          onSelect={() => {
            actions.setStatus('paused');
          }}
        />
      ) : (
        <MenuItem
          title={messages.loops.conclude}
          leading={<DoneIcon />}
          onSelect={() => {
            onConclude(loop);
          }}
        />
      )}
    </Menu>
  );
}

function LoopRowFooter({ loop, actions }: { loop: LoopSummary; actions: LoopActions }) {
  const report = loop.reportUrl !== null && isExternalHref(loop.reportUrl) ? loop.reportUrl : null;
  if (report === null && !actions.failed) return null;
  return (
    <div className="flex flex-col gap-2 px-4 pb-3">
      {report === null ? null : (
        <TextLink
          href={report}
          target="_blank"
          rel="noopener noreferrer"
          className="self-start min-h-6 text-xs max-shell:min-h-11"
        >
          <DeliverableIcon size="small" />
          {messages.loops.report}
        </TextLink>
      )}
      {actions.failed ? (
        <FailureNotice summary={messages.loops.changeFailed} error={actions.error} />
      ) : null}
    </div>
  );
}

function LoopRow({ projectId, loop, now, onConclude }: LoopRowProps) {
  const actions = useLoopActions(projectId, loop.scope);
  const done = loopStatus(loop, new Date(now)).kind === 'done';
  return (
    <li className="relative flex flex-col rounded-lg border border-line bg-surface">
      <LoopRowLink projectId={projectId} loop={loop} now={now} />
      <LoopRowMenu loop={loop} done={done} actions={actions} onConclude={onConclude} />
      <LoopRowFooter loop={loop} actions={actions} />
    </li>
  );
}

type Listing = UseQueryResult<LoopsResponse, unknown>;

interface LoopListProps {
  projectId: string;
  listing: Listing;
  loops: LoopSummary[];
  shown: LoopSummary[];
  now: number;
  onConclude: (loop: LoopSummary) => void;
}

function LoopList({ projectId, listing, loops, shown, now, onConclude }: LoopListProps) {
  if (listing.data === undefined) {
    if (!listing.isError) return <SkeletonRows label={messages.loops.loading} rows={4} />;
    return (
      <FailureNotice
        summary={messages.loops.listFailed}
        error={listing.error}
        onRetry={() => {
          void listing.refetch();
        }}
      />
    );
  }
  if (!listing.data.available) {
    return <EmptyState icon={<LoopIcon />} title={messages.loops.unavailable} />;
  }
  if (loops.length === 0) return <EmptyState icon={<LoopIcon />} title={messages.loops.empty} />;
  return (
    <>
      {listing.data.unreadable.length > 0 ? (
        <Banner tone="neutral" icon={<WarningIcon active />}>
          {messages.loops.unreadableLoops(listing.data.unreadable.length)}
        </Banner>
      ) : null}
      {shown.length === 0 ? (
        <p className="text-dense text-ink-muted">{messages.loops.allDone}</p>
      ) : (
        <ul aria-label={messages.loops.listLabel} className="flex flex-col gap-3">
          {shown.map((loop) => (
            <LoopRow
              key={loop.scope}
              projectId={projectId}
              loop={loop}
              now={now}
              onConclude={onConclude}
            />
          ))}
        </ul>
      )}
    </>
  );
}

interface ShowDoneProps {
  doneCount: number;
  showDone: boolean;
  onShowDone: (showDone: boolean) => void;
}

function ShowDone({ doneCount, showDone, onShowDone }: ShowDoneProps) {
  if (doneCount === 0) return null;
  return (
    <span className="flex items-center gap-2">
      <Checkbox label={messages.loops.showDone} checked={showDone} onCheckedChange={onShowDone} />
      <span className="text-xs text-ink-muted tabular-nums">
        {messages.loops.doneCount(doneCount)}
      </span>
    </span>
  );
}

interface ConcludeFromListProps {
  projectId: string;
  loop: LoopSummary;
  now: number;
  onClose: () => void;
}

function ConcludeFromList({ projectId, loop, now, onClose }: ConcludeFromListProps) {
  return (
    <ConcludeLoopDialog
      projectId={projectId}
      scope={loop.scope}
      title={loop.title}
      openItems={loop.counts.open + loop.counts.inProgress + loop.counts.blocked}
      running={loopStatus(loop, new Date(now)).kind === 'running'}
      onClose={onClose}
    />
  );
}

function LoopsOfProject({ projectId, projectName }: { projectId: string; projectName: string }) {
  const client = useApiClient();
  const [showDone, setShowDone] = useState(false);
  const [toConclude, setToConclude] = useState<LoopSummary | null>(null);
  const listing = useQuery({
    queryKey: loopsQueryKey(projectId),
    queryFn: () => client.loops(projectId),
    refetchInterval: LOOPS_REFRESH_MS,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const now = useNow() ?? listing.dataUpdatedAt;
  const loaded = listing.data?.loops;
  const loops = useMemo(() => loopsInOrder(loaded ?? [], new Date(now)), [loaded, now]);
  const isDone = (loop: LoopSummary) => loopStatus(loop, new Date(now)).kind === 'done';
  const doneCount = loops.filter(isDone).length;
  const shown = showDone ? loops : loops.filter((loop) => !isDone(loop));
  useDocumentTitle(messages.loops.title(projectName));

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1 className="text-xl font-semibold tracking-title">
            {messages.loops.title(projectName)}
          </h1>
          <ShowDone doneCount={doneCount} showDone={showDone} onShowDone={setShowDone} />
        </div>
        <LoopList
          projectId={projectId}
          listing={listing}
          loops={loops}
          shown={shown}
          now={now}
          onConclude={setToConclude}
        />
      </div>
      {toConclude === null ? null : (
        <ConcludeFromList
          projectId={projectId}
          loop={toConclude}
          now={now}
          onClose={() => {
            setToConclude(null);
          }}
        />
      )}
    </div>
  );
}

export function LoopsPage() {
  const project = useRouteProject();
  if (project === null) return <UnknownProject />;
  return <LoopsOfProject key={project.id} projectId={project.id} projectName={project.name} />;
}
