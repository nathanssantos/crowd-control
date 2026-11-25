import type {
  BlockerFact,
  BlockerKind,
  EventEnvelope,
  MeetingSummary,
  MovedFact,
  Pending,
  PendingKind,
  Review,
  RunningFact,
  WaitingFact,
} from '@crowd-control/protocol';
import { pendingsInOrder, type WorkspaceState } from './workspace.ts';

const LONGEST_REQUEST_TITLE = 100;

const WAITS_FOR_YOU: ReadonlySet<PendingKind> = new Set([
  'review_requested',
  'open_threads',
  'changes_requested',
  'ready_to_merge',
  'card_rejected',
  'card_to_move',
  'loop_paused',
]);

const BLOCKER_OF_PENDING: Partial<Record<PendingKind, BlockerKind>> = {
  pipeline_failed: 'pipeline_failed',
  conflicts: 'conflicts',
  source_failed: 'source_failed',
};

const REVIEW_NEEDS_THE_AUTHOR: ReadonlySet<PendingKind> = new Set([
  'open_threads',
  'changes_requested',
  'ready_to_merge',
  'pipeline_failed',
  'conflicts',
]);

export type MeetingWorkspace = Pick<
  WorkspaceState,
  'projects' | 'requests' | 'sessions' | 'attention' | 'pendings' | 'dismissed'
>;

export interface MeetingInput {
  workspace: MeetingWorkspace;
  events: EventEnvelope[];
  reviews: Record<string, Review[]>;
  since: string;
  until: string;
}

function firstLine(text: string): string {
  const line = text.trim().split('\n')[0]?.trim() ?? '';
  return line.length > LONGEST_REQUEST_TITLE
    ? `${line.slice(0, LONGEST_REQUEST_TITLE - 1)}…`
    : line;
}

function movedOf(event: EventEnvelope, workspace: MeetingWorkspace): MovedFact | null {
  switch (event.type) {
    case 'board.card_moved': {
      const { projectId, key, title, from, to, reached } = event.payload;
      return {
        kind: 'card_moved',
        at: event.at,
        projectId,
        reference: key,
        title,
        from,
        to,
        reached,
      };
    }
    case 'request.state_changed': {
      if (event.payload.state !== 'done') return null;
      const request = workspace.requests[event.payload.requestId];
      if (!request) return null;
      return {
        kind: 'request_finished',
        at: event.at,
        projectId: request.projectId,
        sessionId: request.sessionId,
        title: firstLine(request.text) || (workspace.sessions[request.sessionId]?.title ?? ''),
      };
    }
    case 'loop.finished': {
      const { loop } = event.payload;
      return {
        kind: 'loop_finished',
        at: event.at,
        projectId: loop.projectId,
        title: loop.title,
        done: loop.counts.done,
      };
    }
    case 'hours.logged': {
      const { projectId, cardKey, hours, logged } = event.payload;
      return logged
        ? { kind: 'hours_logged', at: event.at, projectId, reference: cardKey, hours }
        : null;
    }
    default:
      return null;
  }
}

function waitingOfPending(pending: Pending): WaitingFact {
  return {
    projectId: pending.projectId,
    on: 'you',
    kind: pending.kind,
    reference: pending.reference,
    title: pending.title,
    url: pending.url,
  };
}

function reviewsWaitingForOthers(
  reviews: Record<string, Review[]>,
  pendings: Pending[],
  projects: MeetingWorkspace['projects'],
): WaitingFact[] {
  return Object.entries(reviews)
    .filter(([projectId]) => projectId in projects)
    .flatMap(([projectId, list]) =>
      list
        .filter((review) => review.role === 'mine' && review.draft !== true)
        .filter(
          (review) =>
            !pendings.some(
              (pending) =>
                pending.projectId === projectId &&
                pending.reference === `#${String(review.number)}` &&
                REVIEW_NEEDS_THE_AUTHOR.has(pending.kind),
            ),
        )
        .map((review) => ({
          projectId,
          on: 'others' as const,
          kind: 'review_waiting' as const,
          reference: `#${String(review.number)}`,
          title: review.title,
          url: review.url,
        })),
    );
}

export function meetingSummaryOf(input: MeetingInput): MeetingSummary {
  const { workspace, since, until } = input;
  const known = (projectId: string) => projectId in workspace.projects;
  const pendings = pendingsInOrder(workspace).filter((pending) => known(pending.projectId));
  const sessions = Object.values(workspace.sessions).filter((session) => known(session.projectId));

  const moved = input.events
    .filter((event) => event.at >= since && event.at <= until)
    .flatMap((event) => movedOf(event, workspace) ?? [])
    .filter((fact) => known(fact.projectId))
    .sort((a, b) => a.at.localeCompare(b.at));

  const waiting: WaitingFact[] = [
    ...Object.values(workspace.attention)
      .filter((item) => known(item.projectId))
      .map((item) => ({
        projectId: item.projectId,
        on: 'you' as const,
        kind: item.kind,
        reference: workspace.sessions[item.sessionId]?.title ?? '',
        title: item.title,
        url: null,
      })),
    ...pendings.filter((pending) => WAITS_FOR_YOU.has(pending.kind)).map(waitingOfPending),
    ...reviewsWaitingForOthers(input.reviews, pendings, workspace.projects),
  ];

  const blockers: BlockerFact[] = [
    ...pendings.flatMap((pending) => {
      const kind = BLOCKER_OF_PENDING[pending.kind];
      return kind
        ? [
            {
              projectId: pending.projectId,
              kind,
              reference: pending.reference,
              title: pending.title,
              url: pending.url,
            },
          ]
        : [];
    }),
    ...sessions
      .filter((session) => session.state === 'failed')
      .map((session) => ({
        projectId: session.projectId,
        kind: 'session_failed' as const,
        reference: session.title,
        title: session.preview,
        url: null,
      })),
  ];

  const running: RunningFact[] = sessions
    .filter((session) => session.state === 'working')
    .map((session) => ({
      projectId: session.projectId,
      sessionId: session.id,
      title: session.title,
    }));

  return {
    since,
    until,
    projects: Object.fromEntries(
      Object.values(workspace.projects).map((project) => [project.id, project.name]),
    ),
    moved,
    waiting,
    blockers,
    running,
  };
}
