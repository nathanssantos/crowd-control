import { sessionsCiting } from '@crowd-control/core';
import type {
  CardReference,
  DeliveredByASession,
  LoggedHours,
  RegisteredDelivery,
  TrackedHours,
  WorkItemDetail,
} from '@crowd-control/protocol';
import {
  Badge,
  Banner,
  BranchIcon,
  Button,
  DoneIcon,
  EmptyState,
  NotFoundIcon,
  OfflineIcon,
  OutsideLinkIcon,
  RefreshIcon,
  SkeletonRows,
  TimeIcon,
  TextLink,
  MoveIcon,
} from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { SessionStateChip } from '../../components/stateChips.tsx';
import { isNotFound, retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatHours, formatRelativeTime } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { useBriefNotice } from '../../lib/useBriefNotice.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { DeleteHoursEntry } from '../hours/DeleteHoursEntry.tsx';
import { HoursDialog } from '../hours/HoursDialog.tsx';
import { workItemHoursQueryKey } from '../hours/hoursQueries.ts';
import { UnknownProject } from '../projects/UnknownProject.tsx';
import { useRouteProject } from '../projects/useRouteProject.ts';
import { DeliverableKindIcon, DeliverableLink } from '../session/DeliverablePieces.tsx';
import { deliverableTitle } from '../session/deliverableWords.ts';
import { destinationsOf, useBoardRules, whatTheBoardAllows } from './boardRules.ts';
import { MoveCardDialog } from './MoveCardDialog.tsx';
import { OpenReviewRow } from './OpenReviews.tsx';
import { ACTION_ICONS, useCardActions } from './workActions.ts';
import { workItemPath, workItemQueryKey, workPath } from './workViews.ts';

const words = messages.workItem;

function Region({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Nothing({ children }: { children: ReactNode }) {
  return <p className="text-dense text-ink-muted">{children}</p>;
}

function ReferenceRow({ projectId, card }: { projectId: string; card: CardReference }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-3 py-2 text-dense">
      <TextLink asChild className="font-mono text-xs max-shell:min-h-11">
        <Link to={workItemPath(projectId, card.key)}>{card.key}</Link>
      </TextLink>
      {card.title === null ? null : <span className="wrap-break-word">{card.title}</span>}
      {card.status === null || card.status === '' ? null : <Badge>{card.status}</Badge>}
    </li>
  );
}

function Rows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul
      aria-label={label}
      className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface"
    >
      {children}
    </ul>
  );
}

function Family({ projectId, detail }: { projectId: string; detail: WorkItemDetail }) {
  const { parent, children } = detail.card;
  return (
    <Region title={words.family}>
      {parent === null && children.length === 0 ? <Nothing>{words.noFamily}</Nothing> : null}
      {parent === null ? null : (
        <>
          <p className="text-xs text-ink-muted">{words.parent}</p>
          <Rows label={words.parent}>
            <ReferenceRow projectId={projectId} card={parent} />
          </Rows>
        </>
      )}
      {children.length === 0 ? null : (
        <>
          <p className="text-xs text-ink-muted">{words.children}</p>
          <Rows label={words.children}>
            {children.map((child) => (
              <ReferenceRow key={child.key} projectId={projectId} card={child} />
            ))}
          </Rows>
        </>
      )}
    </Region>
  );
}

function RegisteredRow({ delivery }: { delivery: RegisteredDelivery }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-dense">
      <span>{words.inRegistry(delivery.review)}</span>
      {delivery.stage === null ? null : (
        <Badge>{messages.deliveries.stages[delivery.stage] ?? delivery.stage}</Badge>
      )}
      {delivery.branch === null ? null : (
        <span className="inline-flex items-center gap-1 font-mono text-xs wrap-anywhere text-ink-muted">
          <BranchIcon size="small" />
          {delivery.branch}
        </span>
      )}
    </li>
  );
}

function Code({ detail }: { detail: WorkItemDetail }) {
  const nothing = detail.reviews.length === 0 && detail.deliveries.length === 0;
  return (
    <Region title={words.code}>
      {nothing ? (
        <Nothing>{words.noCode}</Nothing>
      ) : (
        <Rows label={words.code}>
          {detail.reviews.map((review) => (
            <OpenReviewRow key={`${review.repository}#${String(review.number)}`} review={review} />
          ))}
          {detail.deliveries.map((delivery) => (
            <RegisteredRow key={delivery.review} delivery={delivery} />
          ))}
        </Rows>
      )}
    </Region>
  );
}

function Sessions({
  projectId,
  detail,
  now,
}: {
  projectId: string;
  detail: WorkItemDetail;
  now: number;
}) {
  const requests = usePanelStore((state) => state.workspace.requests);
  const sessions = usePanelStore((state) => state.workspace.sessions);
  const citing = sessionsCiting(requests, {
    projectId,
    key: detail.card.key,
    url: detail.card.url,
  }).flatMap(({ sessionId, requestIds }) => {
    const session = sessions[sessionId];
    const newest = requestIds[0] === undefined ? undefined : requests[requestIds[0]];
    return session === undefined ? [] : [{ session, newest, count: requestIds.length }];
  });
  return (
    <Region title={words.sessions}>
      {citing.length === 0 ? (
        <Nothing>{words.noSessions}</Nothing>
      ) : (
        <Rows label={words.sessions}>
          {citing.map(({ session, newest, count }) => {
            const when = newest === undefined ? null : formatRelativeTime(newest.createdAt, now);
            return (
              <li
                key={session.id}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-dense"
              >
                <TextLink asChild className="max-shell:min-h-11">
                  <Link to={`/sessions/${encodeURIComponent(session.id)}`}>
                    {session.main ? messages.agent.projectAgent : session.title}
                  </Link>
                </TextLink>
                <SessionStateChip state={session.state} />
                <span className="text-xs text-ink-muted tabular-nums">
                  {words.requestCount(count)}
                </span>
                {when === null ? null : (
                  <span className="text-xs text-ink-muted tabular-nums">
                    {words.lastRequest(when)}
                  </span>
                )}
                {newest === undefined ? null : (
                  <span className="line-clamp-2 basis-full text-xs wrap-break-word text-ink-muted">
                    {newest.text}
                  </span>
                )}
              </li>
            );
          })}
        </Rows>
      )}
    </Region>
  );
}

function HoursRows<Entry extends LoggedHours>({
  label,
  entries,
  now,
  actionOf,
}: {
  label: string;
  entries: Entry[];
  now: number;
  actionOf?: (entry: Entry) => ReactNode;
}) {
  return (
    <Rows label={label}>
      {entries.map((entry) => {
        const when = entry.at === null ? null : (formatRelativeTime(entry.at, now) ?? entry.at);
        return (
          <li
            key={`${String(entry.at)}:${entry.description}`}
            className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-3 py-2 text-dense"
          >
            <span className="font-medium tabular-nums">
              {words.hoursEntry(formatHours(entry.hours))}
            </span>
            <span className="wrap-break-word">{entry.description}</span>
            {when === null ? null : (
              <span className="text-xs text-ink-muted tabular-nums">{when}</span>
            )}
            {actionOf?.(entry)}
          </li>
        );
      })}
    </Rows>
  );
}

function Hours({
  projectId,
  detail,
  now,
}: {
  projectId: string;
  detail: WorkItemDetail;
  now: number;
}) {
  const client = useApiClient();
  const [logging, setLogging] = useState(false);
  const logButton = useRef<HTMLButtonElement>(null);
  const hours = useQuery({
    queryKey: workItemHoursQueryKey(projectId, detail.card.key),
    queryFn: () => client.workItemHours(projectId, detail.card.key),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const registered = detail.deliveries.flatMap((delivery) => delivery.hours);
  const hoursCard = hours.data?.canDelete === true ? hours.data.card : null;
  const deletionOf = (entry: TrackedHours) =>
    hoursCard === null || entry.id === null ? null : (
      <DeleteHoursEntry
        projectId={projectId}
        cardKey={detail.card.key}
        hoursCard={hoursCard}
        entryId={entry.id}
        entry={entry}
        onDeleted={() => {
          void hours.refetch();
          logButton.current?.focus();
        }}
      />
    );
  return (
    <Region title={words.hours}>
      {hours.data?.available === true ? (
        <span className="flex">
          <Button
            ref={logButton}
            size="sm"
            onClick={() => {
              setLogging(true);
            }}
          >
            <TimeIcon size="button" />
            {messages.planning.logHours}
          </Button>
        </span>
      ) : null}
      {logging ? (
        <HoursDialog
          projectId={projectId}
          cardKey={detail.card.key}
          cardTitle={detail.card.title}
          onClose={() => {
            setLogging(false);
          }}
        />
      ) : null}
      {hours.isPending ? (
        <SkeletonRows label={words.hoursLoading} rows={1} />
      ) : hours.isError ? (
        <FailureNotice
          summary={words.hoursFailed}
          error={hours.error}
          onRetry={() => {
            void hours.refetch();
          }}
        />
      ) : !hours.data.available ? (
        <Nothing>{words.hoursUnavailable}</Nothing>
      ) : hours.data.entries.length === 0 ? (
        <Nothing>{words.noHours}</Nothing>
      ) : (
        <>
          <p className="text-xs text-ink-muted tabular-nums">
            {words.hoursTotal(formatHours(hours.data.totalHours))}
          </p>
          <HoursRows
            label={words.hours}
            entries={hours.data.entries}
            now={now}
            actionOf={deletionOf}
          />
        </>
      )}
      {registered.length === 0 || hours.data?.available === true ? null : (
        <>
          <p className="text-xs text-ink-muted">{words.hoursInRegistry}</p>
          <HoursRows label={words.hoursInRegistry} entries={registered} now={now} />
        </>
      )}
    </Region>
  );
}

function DeliverableRow({ made, now }: { made: DeliveredByASession; now: number }) {
  const deliverable = {
    ...made,
    toolUseId: made.id,
    byMainAgent: true,
    updatedAt: null,
  };
  const when = formatRelativeTime(made.at, now);
  return (
    <li className="flex flex-col gap-1 px-3 py-2 text-dense">
      <span className="flex flex-wrap items-center gap-2 font-medium">
        <DeliverableKindIcon kind={made.kind} />
        <span className="wrap-break-word">{deliverableTitle(deliverable)}</span>
        {when === null ? null : (
          <span className="text-xs font-normal text-ink-muted tabular-nums">{when}</span>
        )}
      </span>
      {made.note === '' ? null : (
        <span className="text-xs wrap-break-word text-ink-muted">{made.note}</span>
      )}
      <DeliverableLink deliverable={deliverable} />
    </li>
  );
}

function Deliverables({ detail, now }: { detail: WorkItemDetail; now: number }) {
  return (
    <Region title={words.deliverables}>
      {detail.deliverables.length === 0 ? (
        <Nothing>{words.noDeliverables}</Nothing>
      ) : (
        <Rows label={words.deliverables}>
          {detail.deliverables.map((made) => (
            <DeliverableRow key={`${made.sessionId}:${made.id}`} made={made} now={now} />
          ))}
        </Rows>
      )}
    </Region>
  );
}

interface DetailProps {
  projectId: string;
  detail: WorkItemDetail;
  now: number;
  reading: boolean;
  onReadAgain: () => void;
}

function Detail({ projectId, detail, now, reading, onReadAgain }: DetailProps) {
  const { card } = detail;
  const [moving, setMoving] = useState(false);
  const movedNotice = useBriefNotice();
  const board = useBoardRules(projectId, true);
  const { actions } = useCardActions(projectId);
  const destinations = destinationsOf(board.rules, card.status);
  const allowed = whatTheBoardAllows(board.rules);
  const readAt = formatRelativeTime(detail.readAt, now);

  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="font-mono text-xs text-ink-muted">{card.key}</p>
        <h1 className="text-xl font-semibold tracking-title wrap-break-word">{card.title}</h1>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-dense text-ink-muted">
          <Badge tone="accent">{card.status}</Badge>
          {card.type === null ? null : <span>{card.type}</span>}
          {card.owner === null ? null : <span>{words.owner(card.owner)}</span>}
          {detail.fromTheBoard && readAt !== null ? (
            <span className="tabular-nums">{words.readAt(readAt)}</span>
          ) : null}
          {card.url !== null && isExternalHref(card.url) ? (
            <TextLink
              href={card.url}
              target="_blank"
              rel="noopener noreferrer"
              className="max-shell:min-h-11"
            >
              {words.openAtSource}
              <OutsideLinkIcon size="small" />
            </TextLink>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {actions.map((action, index) => {
            const Icon = ACTION_ICONS[action.icon];
            return (
              <Button
                key={action.label}
                size="sm"
                variant={index === 0 ? 'primary' : 'secondary'}
                onClick={() => {
                  action.start(card);
                }}
              >
                <Icon size="button" />
                {action.label}
              </Button>
            );
          })}
          <Button
            size="sm"
            disabled={destinations.length === 0}
            onClick={() => {
              setMoving(true);
            }}
          >
            <MoveIcon size="button" />
            {messages.board.moveTo}
          </Button>
          <Button size="sm" variant="ghost" disabled={reading} onClick={onReadAgain}>
            <RefreshIcon size="button" />
            {reading ? words.reading : words.readAgain}
          </Button>
        </div>
        {allowed === null ? null : <p className="text-xs text-ink-muted">{allowed}</p>}
        <span role="status" className="contents">
          {movedNotice.shown ? (
            <Banner tone="success" icon={<DoneIcon />}>
              {messages.board.moved(card.key, card.status)}
            </Banner>
          ) : null}
        </span>
        {detail.fromTheBoard ? null : (
          <Banner tone="neutral" icon={<OfflineIcon />}>
            <p>{words.notLive(readAt ?? detail.readAt)}</p>
            {detail.problem === null ? null : <p className="text-xs">{detail.problem}</p>}
          </Banner>
        )}
      </div>
      <Region title={words.description}>
        {card.description === null ? (
          <Nothing>{words.noDescription}</Nothing>
        ) : (
          <p className="max-w-reading text-sm wrap-break-word whitespace-pre-wrap">
            {card.description}
          </p>
        )}
      </Region>
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <Family projectId={projectId} detail={detail} />
        <Code detail={detail} />
        <Sessions projectId={projectId} detail={detail} now={now} />
        <Deliverables detail={detail} now={now} />
        <Hours projectId={projectId} detail={detail} now={now} />
      </div>
      {moving && board.rules !== null ? (
        <MoveCardDialog
          projectId={projectId}
          card={card}
          rules={board.rules}
          onClose={() => {
            setMoving(false);
          }}
          onMoved={() => {
            movedNotice.show();
          }}
        />
      ) : null}
    </>
  );
}

function ItemOfProject({ projectId, cardKey }: { projectId: string; cardKey: string }) {
  const client = useApiClient();
  const item = useQuery({
    queryKey: workItemQueryKey(projectId, cardKey),
    queryFn: () => client.workItem(projectId, cardKey),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const now = useNow() ?? item.dataUpdatedAt;
  useDocumentTitle(item.data === undefined ? cardKey : `${cardKey} · ${item.data.card.title}`);

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-6xl flex-col gap-6 px-4 py-6">
        <TextLink asChild className="self-start text-dense max-shell:min-h-11">
          <Link to={workPath()}>{words.back}</Link>
        </TextLink>
        {item.data !== undefined ? (
          <Detail
            projectId={projectId}
            detail={item.data}
            now={now}
            reading={item.isFetching}
            onReadAgain={() => {
              void item.refetch();
            }}
          />
        ) : item.isError && isNotFound(item.error) ? (
          <EmptyState icon={<NotFoundIcon />} title={words.notFound} />
        ) : item.isError ? (
          <FailureNotice
            summary={words.loadFailed}
            error={item.error}
            onRetry={() => {
              void item.refetch();
            }}
          />
        ) : (
          <SkeletonRows label={words.loading} rows={6} />
        )}
      </div>
    </div>
  );
}

export function WorkItemPage() {
  const { key } = useParams();
  const project = useRouteProject();
  if (project === null || key === undefined) return <UnknownProject />;
  return <ItemOfProject key={`${project.id}:${key}`} projectId={project.id} cardKey={key} />;
}
