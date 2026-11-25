import {
  fleetTotals,
  machineBudget,
  type ProjectOverview,
  projectOverviews,
} from '@crowd-control/core';
import {
  FailedIcon,
  PulseDot,
  QueuedIcon,
  StateChip,
  StoppedIcon,
  TerminalIcon,
  TextLink,
  Tooltip,
  WaitingIcon,
} from '@crowd-control/ui';
import { useQueries } from '@tanstack/react-query';
import { useId, useMemo } from 'react';
import { Link } from 'react-router';
import { formatCost } from '../../lib/format.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { ResumeButton } from './ResumeButton.tsx';
import { sessionPath } from './fleetPaths.ts';

const words = messages.fleet;
const HOUR_MS = 1000 * 60 * 60; // 1 h
const DECLARATION_STALE_MS = 1000 * 60; // 1 min

function ProjectName({ overview }: { overview: ProjectOverview }) {
  const { project } = overview;
  if (project.mainSessionId === null) {
    return <span className="min-w-0 truncate text-sm font-medium">{project.name}</span>;
  }
  return (
    <TextLink asChild className="min-w-0 text-sm max-shell:min-h-11">
      <Link to={sessionPath(project.mainSessionId)}>
        <span className="truncate">{project.name}</span>
      </Link>
    </TextLink>
  );
}

function StateCounts({ overview }: { overview: ProjectOverview }) {
  const waitingInTerminal = overview.terminals.filter(
    (terminal) => terminal.waiting !== null,
  ).length;
  const waiting = overview.waiting + waitingInTerminal;
  const quiet =
    overview.working + waiting + overview.failed + overview.queued + overview.stopped.length === 0;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {waiting === 0 ? null : (
        <StateChip
          tone="attention"
          icon={<WaitingIcon size="small" active />}
          label={words.waiting(waiting)}
        />
      )}
      {overview.working === 0 ? null : (
        <StateChip tone="accent" icon={<PulseDot />} label={words.working(overview.working)} />
      )}
      {overview.failed === 0 ? null : (
        <StateChip
          tone="danger"
          icon={<FailedIcon size="small" />}
          label={words.failed(overview.failed)}
        />
      )}
      {overview.stopped.length === 0 ? null : (
        <StateChip
          tone="muted"
          icon={<StoppedIcon size="small" />}
          label={words.stopped(overview.stopped.length)}
        />
      )}
      {overview.queued === 0 ? null : (
        <StateChip
          tone="neutral"
          icon={<QueuedIcon size="small" />}
          label={words.queued(overview.queued)}
        />
      )}
      {overview.terminals.length === 0 ? null : (
        <StateChip
          tone="neutral"
          icon={<TerminalIcon size="small" />}
          label={words.inTerminal(overview.terminals.length)}
        />
      )}
      {quiet && overview.terminals.length === 0 ? (
        <span className="text-dense text-ink-muted">{words.nothingRuns}</span>
      ) : null}
    </span>
  );
}

interface ProjectOverviewRowProps {
  overview: ProjectOverview;
  heavyProblem: boolean;
}

function ProjectOverviewRow({ overview, heavyProblem }: ProjectOverviewRowProps) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ProjectName overview={overview} />
        <span className="ml-auto flex flex-wrap items-baseline gap-x-3 text-xs text-ink-muted tabular-nums">
          {overview.agents === 0 ? null : <span>{words.projectAgents(overview.agents)}</span>}
          <span>{words.weekCost(formatCost(overview.weekCostUsd))}</span>
        </span>
      </span>
      <StateCounts overview={overview} />
      {overview.stopped.length === 0 ? null : (
        <ul className="flex flex-col gap-2 border-l-2 border-line-strong pl-3">
          {overview.stopped.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex min-w-0 flex-1 basis-40 flex-col">
                <TextLink asChild className="max-w-full self-start text-dense max-shell:min-h-11">
                  <Link to={sessionPath(session.id)}>
                    <span className="truncate">{session.title}</span>
                  </Link>
                </TextLink>
                <span className="text-xs text-ink-muted">{words.stoppedRow}</span>
              </span>
              <ResumeButton session={session} />
            </li>
          ))}
        </ul>
      )}
      {heavyProblem ? (
        <p className="text-xs text-danger-ink">{words.heavyProblem(overview.project.name)}</p>
      ) : null}
    </li>
  );
}

export function ProjectsOverview() {
  const workspace = usePanelStore((state) => state.workspace);
  const client = useApiClient();
  const headingId = useId();
  const now = useNow();
  const hour = now === null ? null : Math.floor(now / HOUR_MS);
  const overviews = useMemo(
    () => (hour === null ? [] : projectOverviews(workspace, new Date(hour * HOUR_MS))),
    [workspace, hour],
  );
  const declarations = useQueries({
    queries: overviews.map(({ project }) => ({
      queryKey: ['heavy-work', project.id],
      queryFn: () => client.fleet.heavyWork(project.id),
      staleTime: DECLARATION_STALE_MS,
      retry: false,
    })),
  });
  if (overviews.length === 0) return null;
  const totals = fleetTotals(overviews);
  const { limit } = machineBudget(workspace);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-base font-semibold tracking-title">
          {words.title}
        </h2>
        <p className="flex flex-wrap items-baseline gap-x-3 text-dense text-ink-muted tabular-nums">
          <span>{words.agents(totals.agents, limit)}</span>
          <Tooltip content={words.weekCostHint}>
            <span>{words.weekCost(formatCost(totals.weekCostUsd))}</span>
          </Tooltip>
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {overviews.map((overview, index) => (
          <ProjectOverviewRow
            key={overview.project.id}
            overview={overview}
            heavyProblem={(declarations[index]?.data?.problem ?? null) !== null}
          />
        ))}
      </ul>
    </section>
  );
}
