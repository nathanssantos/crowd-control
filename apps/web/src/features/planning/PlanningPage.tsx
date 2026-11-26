import { type PlanDay, type PlanEntry, planLayout } from '@crowd-control/core';
import type {
  ConnectedSource,
  EstimatePlanItemBody,
  OrderPlanDayBody,
  PlannableItem,
  PlannedProject,
  PlanResponse,
} from '@crowd-control/protocol';
import {
  Button,
  ConversationIcon,
  EmptyState,
  PlanIcon,
  RefreshIcon,
  SkeletonRows,
  Spinner,
} from '@crowd-control/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatRelativeTime, formatRoughDuration } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useCurrentTime } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { HoursDialog } from '../hours/HoursDialog.tsx';
import { MeetingSummaryDialog } from './MeetingSummaryDialog.tsx';
import { PlanEntryRow, type PlanRowActions } from './PlanEntryRow.tsx';
import {
  dayLabel,
  localDay,
  minutesAsDuration,
  movedWithin,
  PLAN_HORIZON_DAYS,
  summarySince,
} from './planDays.ts';

const words = messages.planning;
const PLAN_QUERY_KEY = ['plan'] as const;

function sourceText(source: ConnectedSource): string {
  if (source.state === null) return words.sourceNeverRead(source.name);
  if (source.state.state === 'error') return words.sourceFailed(source.name);
  if (source.state.state === 'not_configured') return words.sourceNotConfigured(source.name);
  return words.sourceOk(source.name);
}

function SourcesLine({ projects, now }: { projects: PlannedProject[]; now: number }) {
  const connected = projects.filter((project) => project.connectors.length > 0);
  if (connected.length === 0) return null;
  return (
    <ul aria-label={words.sources} className="flex flex-col gap-1 text-xs text-ink-muted">
      {connected.map((project) => (
        <li key={project.projectId} className="text-pretty">
          <span className="font-medium text-ink">{project.name}: </span>
          {project.connectors
            .flatMap((connector) => [
              ...connector.sources.map((source) => (
                <span
                  key={`${connector.id}/${source.id}`}
                  className={source.state?.state === 'error' ? 'text-danger-ink' : undefined}
                >
                  {sourceText(source)}
                  {source.state?.state === 'error' ? ` (${source.state.message})` : ''}
                </span>
              )),
              ...(connector.syncedAt === null
                ? []
                : [
                    <span key={`${connector.id}/read`} className="tabular-nums">
                      {words.readAt(formatRelativeTime(connector.syncedAt, now) ?? '')}
                    </span>,
                  ]),
            ])
            .flatMap((part, index) => (index === 0 ? [part] : [' · ', part]))}
        </li>
      ))}
    </ul>
  );
}

interface EntryListProps extends PlanRowActions {
  entries: PlanEntry[];
  numbered: boolean;
  projectNames: Map<string, string>;
}

function EntryList({ entries, numbered, projectNames, ...actions }: EntryListProps) {
  return (
    <ol className="flex flex-col divide-y divide-line">
      {entries.map((entry, index) => (
        <PlanEntryRow
          key={entry.key}
          entry={entry}
          projectName={
            projectNames.get(entry.item?.projectId ?? entry.key.split('/')[0] ?? '') ?? ''
          }
          position={numbered ? index + 1 : null}
          first={index === 0}
          last={index === entries.length - 1}
          {...actions}
        />
      ))}
    </ol>
  );
}

function DaySection({
  day,
  label,
  ...list
}: { day: PlanDay; label: string } & Omit<EntryListProps, 'entries' | 'numbered'>) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line pb-1.5">
        <h2
          id={headingId}
          className="text-base font-semibold tracking-title first-letter:uppercase"
        >
          {label}
        </h2>
        <span className="text-xs text-ink-muted tabular-nums">
          {[
            ...(day.remainingMinutes > 0
              ? [words.remaining(formatRoughDuration(minutesAsDuration(day.remainingMinutes)))]
              : []),
            ...(day.unestimated > 0 ? [words.unestimated(day.unestimated)] : []),
          ].join(' · ')}
        </span>
      </div>
      {day.entries.length === 0 ? (
        <p className="py-2 text-dense text-ink-muted">{words.dayEmpty}</p>
      ) : (
        <EntryList entries={day.entries} numbered {...list} />
      )}
    </section>
  );
}

function GroupSection({
  title,
  hint,
  entries,
  ...list
}: { title: string; hint?: string } & Omit<EntryListProps, 'numbered'>) {
  const headingId = useId();
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <div className="flex flex-col gap-0.5 border-b border-line pb-1.5">
        <h2 id={headingId} className="text-base font-semibold tracking-title">
          {title}
        </h2>
        {hint === undefined ? null : <p className="text-xs text-ink-muted">{hint}</p>}
      </div>
      <EntryList entries={entries} numbered={false} {...list} />
    </section>
  );
}

export function PlanningPage() {
  useDocumentTitle(words.title);
  const client = useApiClient();
  const queryClient = useQueryClient();
  const now = useCurrentTime();
  const today = localDay(now);
  const unplannedId = useId();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [hoursFor, setHoursFor] = useState<PlannableItem | null>(null);
  const keep = (response: PlanResponse) => {
    queryClient.setQueryData(PLAN_QUERY_KEY, response);
  };
  const plan = useQuery({
    queryKey: PLAN_QUERY_KEY,
    queryFn: () => client.plan(),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const sync = useMutation({ mutationFn: () => client.syncPlan(), onSuccess: keep });
  const order = useMutation({
    mutationFn: (body: OrderPlanDayBody) => client.orderPlanDay(body),
    onSuccess: keep,
  });
  const estimate = useMutation({
    mutationFn: (body: EstimatePlanItemBody) => client.estimatePlanItem(body),
    onSuccess: keep,
  });

  const data = plan.data;
  const layout = useMemo(
    () =>
      data
        ? planLayout({
            plan: data.plan,
            items: data.items,
            typical: Object.fromEntries(
              data.projects.map((project) => [project.projectId, project.typical]),
            ),
            today,
            horizon: PLAN_HORIZON_DAYS,
          })
        : null,
    [data, today],
  );
  const projectNames = useMemo(
    () => new Map((data?.projects ?? []).map((project) => [project.projectId, project.name])),
    [data],
  );
  const loggable = useMemo(
    () =>
      new Set(
        (data?.projects ?? []).flatMap((project) =>
          project.connectors
            .filter((connector) => connector.capabilities.includes('log_time'))
            .map((connector) => `${project.projectId}/${connector.id}`),
        ),
      ),
    [data],
  );

  const actions: PlanRowActions & { projectNames: Map<string, string> } = {
    days: layout?.days.map((day) => day.day) ?? [],
    today,
    projectNames,
    onPlan: (key, day) => {
      if (!data) return;
      order.mutate(
        day === null
          ? { day: null, itemKeys: [key] }
          : {
              day,
              itemKeys: [...(data.plan.days[day] ?? []).filter((other) => other !== key), key],
            },
      );
    },
    onStep: (key, step) => {
      const day = Object.entries(data?.plan.days ?? {}).find(([, keys]) => keys.includes(key));
      if (!day) return;
      order.mutate({ day: day[0], itemKeys: movedWithin(day[1], key, step) });
    },
    onEstimate: (key, minutes) => {
      estimate.mutate({ itemKey: key, minutes });
    },
    onLogHours: setHoursFor,
    canLogHours: (item) =>
      item.boardKey !== null && loggable.has(`${item.projectId}/${item.connector}`),
  };

  const changeFailed = order.isError ? order.error : estimate.isError ? estimate.error : null;

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1 className="text-xl font-semibold tracking-title">{words.title}</h1>
          <span className="flex flex-wrap items-center gap-2">
            {sync.isPending ? (
              <span role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
                <Spinner />
                {words.syncing}
              </span>
            ) : null}
            <Button
              onClick={() => {
                setSummaryOpen(true);
              }}
            >
              <ConversationIcon size="button" />
              {words.summary}
            </Button>
            <Button
              disabled={sync.isPending}
              onClick={() => {
                sync.mutate();
              }}
            >
              <RefreshIcon size="button" />
              {words.sync}
            </Button>
          </span>
        </div>
        {sync.isError ? (
          <FailureNotice
            summary={words.syncFailed}
            error={sync.error}
            onRetry={() => {
              sync.mutate();
            }}
          />
        ) : null}
        {changeFailed === null ? null : (
          <FailureNotice summary={words.changeFailed} error={changeFailed} />
        )}
        {plan.isPending ? (
          <SkeletonRows label={words.loading} rows={4} />
        ) : plan.isError ? (
          <FailureNotice
            summary={words.loadFailed}
            error={plan.error}
            onRetry={() => {
              void plan.refetch();
            }}
          />
        ) : layout === null || plan.data.projects.length === 0 ? (
          <EmptyState icon={<PlanIcon size="illustration" />} title={words.noProjects} />
        ) : (
          <>
            <SourcesLine projects={plan.data.projects} now={now} />
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
              <div className="flex min-w-0 flex-col gap-6">
                <GroupSection
                  title={words.overdue}
                  hint={words.overdueHint}
                  entries={layout.overdue}
                  {...actions}
                />
                {layout.days.map((day) => (
                  <DaySection
                    key={day.day}
                    day={day}
                    label={dayLabel(day.day, today)}
                    {...actions}
                  />
                ))}
                <GroupSection title={words.later} entries={layout.later} {...actions} />
              </div>
              <section aria-labelledby={unplannedId} className="flex min-w-0 flex-col gap-1">
                <h2
                  id={unplannedId}
                  className="border-b border-line pb-1.5 text-base font-semibold tracking-title"
                >
                  {words.unplanned}
                </h2>
                {plan.data.items.length === 0 ? (
                  <p className="py-2 text-dense text-ink-muted">{words.noItems}</p>
                ) : layout.unplanned.length === 0 ? (
                  <p className="py-2 text-dense text-ink-muted">{words.unplannedEmpty}</p>
                ) : (
                  <EntryList entries={layout.unplanned} numbered={false} {...actions} />
                )}
              </section>
            </div>
          </>
        )}
      </div>
      {summaryOpen ? (
        <MeetingSummaryDialog
          since={summarySince(now)}
          onClose={() => {
            setSummaryOpen(false);
          }}
        />
      ) : null}
      {hoursFor?.boardKey == null ? null : (
        <HoursDialog
          projectId={hoursFor.projectId}
          cardKey={hoursFor.boardKey}
          cardTitle={hoursFor.title}
          onClose={() => {
            setHoursFor(null);
          }}
        />
      )}
    </div>
  );
}
