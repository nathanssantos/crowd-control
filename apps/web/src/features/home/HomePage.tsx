import {
  attentionInOrder,
  type RequestView,
  type SessionSummary,
  waitingCount,
} from '@crowd-control/core';
import type { RequestState } from '@crowd-control/protocol';
import {
  Badge,
  Button,
  ConversationIcon,
  cx,
  DoneIcon,
  EmptyState,
  FOCUS_RING,
  RefreshIcon,
  RequestIcon,
  Spinner,
  TextLink,
} from '@crowd-control/ui';
import { type ReactNode, useId, useMemo } from 'react';
import { Link } from 'react-router';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { AttachmentThumbnails } from '../../components/AttachmentThumbnails.tsx';
import { SessionActivityText } from '../../components/SessionActivityText.tsx';
import { RequestStateChip, SessionStateChip } from '../../components/stateChips.tsx';
import { identityOfSession } from '../../lib/agentIdentity.ts';
import { sessionEngineLabel } from '../../lib/engine.ts';
import { formatCost } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { dismissedCount, requestBoard, sessionsByProject } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { AttentionCard } from '../attention/AttentionCard.tsx';
import { MachineNow } from '../fleet/MachineNow.tsx';
import { ProjectsOverview } from '../fleet/ProjectsOverview.tsx';
import { ElapsedSince } from '../pendings/ElapsedSince.tsx';
import { useSourceCheck } from '../pendings/useSourceCheck.ts';
import { WaitingList } from '../pendings/WaitingList.tsx';
import { useShellActions } from '../shell/shellActions.ts';
import { TerminalRow } from '../terminals/TerminalRow.tsx';
import { AgentEstimate } from '../timings/AgentEstimate.tsx';
import { WorkSummary } from '../work/WorkSummary.tsx';

const STATES_IN_PROGRESS: readonly RequestState[] = ['running', 'waiting'];

function sessionPath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}`;
}

interface HomeSectionProps {
  title: string;
  prominent?: boolean;
  quiet?: boolean;
  action?: ReactNode;
  tourTarget?: string;
  children: ReactNode;
}

function HomeSection({
  title,
  prominent = false,
  quiet = false,
  action,
  tourTarget,
  children,
}: HomeSectionProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      {...(tourTarget === undefined ? {} : { 'data-tour': tourTarget })}
      className={cx('flex', quiet ? 'flex-wrap items-baseline gap-x-3 gap-y-1' : 'flex-col gap-3')}
    >
      {quiet ? (
        <>
          <h2 id={headingId} className="text-base font-semibold tracking-title">
            {title}
          </h2>
          {children}
          {action === undefined ? null : <span className="ml-auto">{action}</span>}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h2
              id={headingId}
              className={cx('font-semibold tracking-title', prominent ? 'text-xl' : 'text-base')}
            >
              {title}
            </h2>
            {action}
          </div>
          {children}
        </>
      )}
    </section>
  );
}

interface RequestCardProps {
  request: RequestView;
  projectName: string | undefined;
}

function RequestCard({ request, projectName }: RequestCardProps) {
  const session = usePanelStore((state) => state.workspace.sessions[request.sessionId]);
  return (
    <li className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <p className="line-clamp-3 min-w-0 flex-1 text-sm wrap-break-word whitespace-pre-wrap">
          {request.text === '' ? (
            <span className="text-ink-muted">{messages.home.requestWithoutText}</span>
          ) : (
            request.text
          )}
        </p>
        <RequestStateChip state={request.state} />
      </div>
      <AttachmentThumbnails attachments={request.attachments} />
      {session ? <AgentIdentityLine identity={identityOfSession(session)} /> : null}
      {session && STATES_IN_PROGRESS.includes(request.state) ? (
        <AgentEstimate estimate={session.estimate} />
      ) : null}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        {projectName === undefined ? null : <span>{projectName}</span>}
        {session?.profile ? <Badge>{sessionEngineLabel(session)}</Badge> : null}
        <TextLink asChild className="max-shell:min-h-11">
          <Link to={sessionPath(request.sessionId)}>{messages.home.openSession}</Link>
        </TextLink>
      </p>
    </li>
  );
}

function SessionRow({ session }: { session: SessionSummary }) {
  return (
    <li>
      <Link
        to={sessionPath(session.id)}
        className={cx(
          'flex flex-col gap-1 px-4 py-3 transition-colors duration-150 hover:bg-raised',
          FOCUS_RING,
          'focus-visible:-outline-offset-2',
        )}
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate text-sm font-medium">{session.title}</span>
          {session.main ? <Badge tone="accent">{messages.home.mainSession}</Badge> : null}
          <span className="ml-auto flex items-center gap-2">
            {session.runningBackgroundIds.length === 0 ? null : (
              <span className="text-xs text-ink-muted tabular-nums">
                {messages.pendings.inBackground(session.runningBackgroundIds.length)}
              </span>
            )}
            <SessionStateChip state={session.state} />
          </span>
        </span>
        <AgentIdentityLine identity={identityOfSession(session)} />
        <span className="line-clamp-1 text-dense wrap-break-word text-ink-muted">
          {session.preview === '' ? messages.home.noPreview : session.preview}
        </span>
        <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
          {session.runningAgentIds.length > 0 ? (
            <span>{messages.home.runningAgents(session.runningAgentIds.length)}</span>
          ) : null}
          <span>{messages.home.cost(formatCost(session.costUsd))}</span>
          <SessionActivityText sessionId={session.id} />
        </span>
      </Link>
    </li>
  );
}

export function HomePage() {
  const workspace = usePanelStore((state) => state.workspace);
  const { openRequestDialog } = useShellActions();
  const attention = useMemo(() => attentionInOrder(workspace), [workspace]);
  const board = useMemo(() => requestBoard(workspace), [workspace]);
  const projectGroups = useMemo(() => sessionsByProject(workspace), [workspace]);
  useDocumentTitle(messages.home.title);

  const projectNameOf = (projectId: string) => workspace.projects[projectId]?.name;
  const hasRequests = board.open.length + board.recentlyFinished.length > 0;
  const waiting = waitingCount(workspace);
  const resolved = dismissedCount(workspace);
  const projectIds = Object.keys(workspace.projects);
  const sources = useSourceCheck();

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-10 px-4 py-6">
        <h1 className="sr-only">{messages.home.title}</h1>

        <HomeSection
          title={messages.home.attentionTitle}
          prominent={waiting > 0}
          quiet={waiting === 0 && resolved === 0}
          tourTarget="attention-section"
          action={
            <span className="flex flex-wrap items-center gap-2">
              {sources.startedAt === null ? null : (
                <span role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
                  <Spinner />
                  {messages.pendings.checking}
                  <ElapsedSince startedAt={sources.startedAt} />
                </span>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={sources.checking || projectIds.length === 0}
                onClick={() => {
                  sources.check(projectIds);
                }}
              >
                <RefreshIcon size="button" />
                {messages.pendings.checkNow}
              </Button>
            </span>
          }
        >
          {waiting === 0 ? (
            <p className="flex items-center gap-1.5 text-dense text-ink-muted">
              <DoneIcon className="text-success-ink" />
              {messages.home.attentionEmptyTitle}
            </p>
          ) : attention.length === 0 ? null : (
            <ul className="flex flex-col gap-3">
              {attention.map((item) => (
                <li key={item.id}>
                  <AttentionCard item={item} />
                </li>
              ))}
            </ul>
          )}
          <WaitingList
            checking={sources.checking}
            onCheckAgain={(projectId) => {
              sources.check([projectId]);
            }}
          />
          {sources.failed ? (
            <FailureNotice summary={messages.pendings.checkFailed} error={sources.error} />
          ) : null}
        </HomeSection>

        <ProjectsOverview />

        <MachineNow />

        <WorkSummary />

        <HomeSection title={messages.home.requestsTitle}>
          {hasRequests ? (
            <>
              {board.open.length > 0 ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {board.open.map((request) => (
                    <RequestCard
                      key={request.id}
                      request={request}
                      projectName={projectNameOf(request.projectId)}
                    />
                  ))}
                </ul>
              ) : null}
              {board.recentlyFinished.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <h3 className="text-dense font-medium text-ink-muted">
                    {messages.home.recentRequests}
                  </h3>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {board.recentlyFinished.map((request) => (
                      <RequestCard
                        key={request.id}
                        request={request}
                        projectName={projectNameOf(request.projectId)}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState
              icon={<RequestIcon />}
              title={messages.home.requestsEmptyTitle}
              description={messages.home.requestsEmptyDescription}
              className="border border-dashed border-line"
              action={
                <Button
                  variant="primary"
                  onClick={() => {
                    openRequestDialog();
                  }}
                >
                  {messages.shell.newRequest}
                </Button>
              }
            />
          )}
        </HomeSection>

        <HomeSection title={messages.home.sessionsTitle}>
          {projectGroups.length === 0 ? (
            <EmptyState
              icon={<ConversationIcon />}
              title={messages.home.sessionsEmptyTitle}
              description={messages.home.sessionsEmptyDescription}
              className="border border-dashed border-line"
            />
          ) : (
            <div className="flex flex-col gap-5">
              {projectGroups.map((group) => (
                <div key={group.project.id} className="flex flex-col gap-1.5">
                  <h3 className="px-1 text-xs font-semibold tracking-label text-ink-muted uppercase">
                    {group.project.name}
                  </h3>
                  <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                    {group.sessions.map((session) => (
                      <SessionRow key={session.id} session={session} />
                    ))}
                    {group.terminals.map((terminal) => (
                      <TerminalRow key={terminal.id} terminal={terminal} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </HomeSection>
      </div>
    </div>
  );
}
