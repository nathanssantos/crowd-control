import type { ProjectView } from '@crowd-control/core';
import type { DeliveriesResponse, Delivery } from '@crowd-control/protocol';
import {
  Badge,
  BranchIcon,
  Button,
  CancelledIcon,
  DoneIcon,
  EditIcon,
  OutsideLinkIcon,
  QueuedIcon,
  RefreshIcon,
  SkeletonRows,
  Spinner,
  StateChip,
  TextLink,
  type Tone,
  WarningIcon,
  WebIcon,
} from '@crowd-control/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useRef } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatHours, formatRelativeTime } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { workItemPath } from './workViews.ts';

const words = messages.deliveries;
const MY_TURN = 'mim';

interface StageLook {
  tone: Tone;
  icon: ReactNode;
}

const UNKNOWN_STAGE: StageLook = { tone: 'neutral', icon: <WarningIcon size="small" /> };
const STAGE_LOOKS: Partial<Record<string, StageLook>> = {
  review_draft: { tone: 'neutral', icon: <EditIcon size="small" /> },
  awaiting_approval: { tone: 'neutral', icon: <QueuedIcon size="small" /> },
  approved: { tone: 'accent', icon: <DoneIcon size="small" /> },
  merged: { tone: 'accent', icon: <BranchIcon size="small" /> },
  in_staging: { tone: 'accent', icon: <WebIcon size="small" /> },
  in_production: { tone: 'success', icon: <DoneIcon size="small" /> },
  closed: { tone: 'muted', icon: <CancelledIcon size="small" /> },
};

function actionWords(delivery: Delivery): string[] {
  return delivery.actions.map((action) => {
    if (action === 'update_base') return words.actions.update_base(delivery.behindBase);
    if (action === 'move_card') return words.actions.move_card(delivery.cardShouldBe);
    return words.actions.others[action] ?? action;
  });
}

function DeliveryRow({ projectId, delivery }: { projectId: string; delivery: Delivery }) {
  const look = STAGE_LOOKS[delivery.stage] ?? UNKNOWN_STAGE;
  const title = delivery.title ?? words.untitled;
  const asked = actionWords(delivery);
  return (
    <li className="flex flex-col gap-1.5 px-3 py-2.5 text-dense">
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-mono text-xs text-ink-muted tabular-nums">#{delivery.review}</span>
        {delivery.url !== null && isExternalHref(delivery.url) ? (
          <TextLink
            href={delivery.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium wrap-break-word"
          >
            {title}
            <OutsideLinkIcon size="small" />
          </TextLink>
        ) : (
          <span className="font-medium wrap-break-word">{title}</span>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
        <StateChip
          tone={look.tone}
          icon={look.icon}
          label={words.stages[delivery.stage] ?? delivery.stage}
        />
        {delivery.turnOf === MY_TURN ? (
          <Badge tone="attention">{words.myTurn}</Badge>
        ) : delivery.turnOf === null ? null : (
          <span>{words.turnOf(delivery.turnOf)}</span>
        )}
        {delivery.card === null ? null : (
          <TextLink asChild className="max-shell:min-h-11">
            <Link to={workItemPath(projectId, delivery.card)}>{words.card(delivery.card)}</Link>
          </TextLink>
        )}
        {delivery.tag === null ? null : <span className="font-mono">{delivery.tag}</span>}
        {delivery.pipeline === null ? null : (
          <span>{messages.work.pipelines[delivery.pipeline] ?? delivery.pipeline}</span>
        )}
        {delivery.hoursLogged > 0 ? (
          <span className="tabular-nums">{words.hours(formatHours(delivery.hoursLogged))}</span>
        ) : null}
      </span>
      {delivery.problem === null ? null : (
        <p className="text-xs text-danger-ink">{words.problem(delivery.problem)}</p>
      )}
      {delivery.missing === null ? null : <p>{words.missing(delivery.missing)}</p>}
      {asked.length === 0 ? null : (
        <ul className="flex flex-wrap gap-1.5">
          {asked.map((action) => (
            <li key={action}>
              <Badge className="whitespace-normal">{action}</Badge>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function Deliveries({ project, now }: { project: ProjectView; now: number }) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const headingId = useId();
  const measuring = useRef(false);
  const queryKey = ['deliveries', project.id];
  const last = useQuery({
    queryKey,
    queryFn: () => client.deliveries(project.id),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const measurement = useMutation({
    mutationFn: () => client.measureDeliveries(project.id),
    onSuccess: (response: DeliveriesResponse) => {
      queryClient.setQueryData(queryKey, response);
    },
    onSettled: () => {
      measuring.current = false;
    },
  });
  const measure = () => {
    if (measuring.current) return;
    measuring.current = true;
    measurement.mutate();
  };

  if (last.data?.available === false) return null;
  const snapshot = last.data?.snapshot ?? null;
  const measured = snapshot === null ? null : formatRelativeTime(snapshot.measuredAt, now);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 id={headingId} className="text-sm font-semibold">
          {words.title(project.name)}
        </h3>
        {measured === null ? null : (
          <span className="text-xs text-ink-muted tabular-nums">{words.measured(measured)}</span>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {measurement.isPending ? (
            <span role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
              <Spinner />
              {words.measuring}
            </span>
          ) : null}
          <Button
            size="sm"
            data-tour="work-measure"
            disabled={measurement.isPending || last.isPending}
            onClick={measure}
          >
            <RefreshIcon size="button" />
            {words.measure(project.name)}
          </Button>
        </span>
      </div>
      <p className="text-xs text-ink-muted">{words.whatItDoes}</p>
      {measurement.isError ? (
        <FailureNotice summary={words.measureFailed} error={measurement.error} onRetry={measure} />
      ) : null}
      {last.isPending ? (
        <SkeletonRows label={messages.loading} rows={2} />
      ) : last.isError ? (
        <FailureNotice
          summary={words.loadFailed}
          error={last.error}
          onRetry={() => {
            void last.refetch();
          }}
        />
      ) : snapshot === null ? (
        <p className="text-dense text-ink-muted">{words.never}</p>
      ) : (
        <>
          {snapshot.warnings.map((warning) => (
            <p key={warning} className="text-xs text-ink-muted">
              {warning}
            </p>
          ))}
          {snapshot.deliveries.length === 0 ? (
            <p className="text-dense text-ink-muted">{words.none}</p>
          ) : (
            <ul
              aria-labelledby={headingId}
              className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface"
            >
              {snapshot.deliveries.map((delivery) => (
                <DeliveryRow key={delivery.review} projectId={project.id} delivery={delivery} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
