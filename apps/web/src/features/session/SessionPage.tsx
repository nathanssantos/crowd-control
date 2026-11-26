import { flowSummary, openAttentionOf, sessionFlow } from '@crowd-control/core';
import { use, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  cx,
  Dialog,
  EmptyState,
  flowSummaryParts,
  NotFoundIcon,
  SkeletonRows,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from '@crowd-control/ui';
import { Link, useLocation, useParams } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { onGuidePreparation, signalGuide } from '../../guides/signals.ts';
import { useBreakpoint } from '../../lib/useBreakpoint.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useGuidedMode } from '../../lib/useGuidedMode.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { AttentionCard } from '../attention/AttentionCard.tsx';
import { wantedAttentionId } from '../attention/attentionTarget.ts';
import { SessionNotices } from '../fleet/SessionNotices.tsx';
import { useEngineChoice } from '../engine/useEngineChoice.ts';
import { Composer } from '../requests/Composer.tsx';
import { GuidedSessionRequests } from '../requests/GuidedSessionRequests.tsx';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { TimingsContext } from '../timings/timingsContext.ts';
import { useProjectTimings } from '../timings/useProjectTimings.ts';
import { SESSION_FLOW_WORDS } from '../flow/flowWords.ts';
import { Conversation, type ItemToReveal } from './Conversation.tsx';
import { roomForThePinned } from './pinnedRoom.ts';
import { SessionFlow } from './SessionFlow.tsx';
import { SessionHeader } from './SessionHeader.tsx';
import { type AgentToReveal, SessionPanel, type SessionPanelTab } from './SessionPanel.tsx';
import { useSessionTranscript } from './useSessionTranscript.ts';

const CONVERSATION_VIEW = 'conversation';
const FLOW_VIEW = 'flow';
type SessionViewName = typeof CONVERSATION_VIEW | typeof FLOW_VIEW;

function isSessionView(value: string): value is SessionViewName {
  return value === CONVERSATION_VIEW || value === FLOW_VIEW;
}

function SessionView({ sessionId }: { sessionId: string }) {
  const workspace = usePanelStore((state) => state.workspace);
  const session = workspace.sessions[sessionId];
  const history = useSessionTranscript(sessionId);
  const attention = useMemo(
    () =>
      openAttentionOf(workspace, sessionId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [workspace, sessionId],
  );
  const shell = use(ShellActionsContext);
  const location = useLocation();
  const attentionToFocus = wantedAttentionId(location.state);
  const pinnedRoom = roomForThePinned(attention);
  const panelBesideConversation = useBreakpoint('panel');
  const roomy = useBreakpoint('sm');
  const guided = useGuidedMode();
  const [panelTab, setPanelTab] = useState<SessionPanelTab>('steps');
  const [panelDrawerOpen, setPanelDrawerOpen] = useState(false);
  const [view, setView] = useState<SessionViewName>(CONVERSATION_VIEW);
  const [itemToReveal, setItemToReveal] = useState<ItemToReveal | null>(null);
  const [agentToReveal, setAgentToReveal] = useState<AgentToReveal | null>(null);
  const revealCount = useRef(0);
  const loadedTranscript = history.transcript;
  const flowLine = useMemo(() => {
    if (loadedTranscript === null) return '';
    const flow = sessionFlow(loadedTranscript, Object.values(workspace.attention));
    return flowSummaryParts(flowSummary(flow), SESSION_FLOW_WORDS).join(' · ');
  }, [loadedTranscript, workspace.attention]);
  const engineChoice = useEngineChoice(
    session === undefined
      ? null
      : {
          sessionId,
          chosenModel: session.chosenModel,
          chosenEffort: session.chosenEffort,
        },
  );
  const timings = useProjectTimings(session?.projectId ?? null, loadedTranscript);
  useDocumentTitle(session?.title ?? messages.session.notFoundTitle);

  useEffect(
    () =>
      onGuidePreparation((preparation) => {
        if (preparation === 'open-session-panel' && !panelBesideConversation) {
          setPanelDrawerOpen(true);
        }
      }),
    [panelBesideConversation],
  );

  if (!session) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        {history.settled ? (
          <EmptyState
            icon={<NotFoundIcon />}
            title={messages.session.notFoundTitle}
            description={messages.session.notFoundDescription}
            action={
              <Button asChild>
                <Link to="/">{messages.session.backHome}</Link>
              </Button>
            }
          />
        ) : (
          <SkeletonRows label={messages.loading} rows={5} className="w-full" />
        )}
      </div>
    );
  }

  const openFlowView = () => {
    setView(FLOW_VIEW);
    signalGuide('session-flow-opened');
  };
  const nextReveal = () => {
    revealCount.current += 1;
    return String(revealCount.current);
  };
  const showInConversation = (itemId: string) => {
    setView(CONVERSATION_VIEW);
    setItemToReveal({ itemId, request: nextReveal() });
  };
  const showSteps = () => {
    setPanelTab('steps');
    if (!panelBesideConversation) setPanelDrawerOpen(true);
  };
  const showAgent = (agentId: string) => {
    setPanelTab('agents');
    setAgentToReveal({ agentId, request: nextReveal() });
    if (!panelBesideConversation) setPanelDrawerOpen(true);
  };

  const projectName = workspace.projects[session.projectId]?.name;
  const { transcript } = history;
  const panel =
    transcript === null ? null : (
      <SessionPanel
        transcript={transcript}
        tab={panelTab}
        onTabChange={setPanelTab}
        revealAgent={agentToReveal}
      />
    );

  return (
    <TimingsContext value={timings}>
      <div className="flex h-full min-h-0">
        <section className="flex min-w-0 flex-1 flex-col">
          <SessionHeader
            session={session}
            {...(projectName === undefined ? {} : { projectName })}
            {...(transcript === null ? {} : { observedAgent: transcript.main })}
            engineChoice={engineChoice}
            {...(transcript === null ? {} : { transcript })}
            flowLine={flowLine}
            onOpenFlow={openFlowView}
            {...(shell === null
              ? {}
              : {
                  onOpenHistory: () => {
                    shell.openHistory(session.projectId);
                  },
                })}
            {...(panelBesideConversation
              ? {}
              : {
                  onOpenPanel: () => {
                    setPanelDrawerOpen(true);
                  },
                })}
          />
          {transcript === null ? (
            <div className="flex min-h-40 flex-1 items-center justify-center p-6">
              {history.failed ? (
                <FailureNotice
                  summary={messages.session.loadFailed}
                  error={history.error}
                  onRetry={history.retry}
                />
              ) : (
                <SkeletonRows
                  label={messages.session.loadingConversation}
                  rows={6}
                  className="w-full self-start"
                />
              )}
            </div>
          ) : (
            <Tabs
              value={view}
              onValueChange={(value) => {
                if (value === FLOW_VIEW) openFlowView();
                else if (isSessionView(value)) setView(value);
              }}
              className={cx('flex-1', view === FLOW_VIEW ? 'min-h-72' : pinnedRoom.conversation)}
            >
              <TabList label={messages.session.views}>
                <Tab value={CONVERSATION_VIEW}>{messages.session.viewConversation}</Tab>
                <Tab value={FLOW_VIEW} tourTarget="tab-flow">
                  {messages.session.viewFlow}
                </Tab>
              </TabList>
              <TabPanel value={CONVERSATION_VIEW} flush>
                <Conversation
                  transcript={transcript}
                  workingSince={session.state === 'working' ? session.lastActivityAt : null}
                  reveal={itemToReveal}
                />
              </TabPanel>
              <TabPanel value={FLOW_VIEW} flush>
                <SessionFlow
                  transcript={transcript}
                  onShowAgent={showAgent}
                  onShowInConversation={showInConversation}
                  onShowSteps={showSteps}
                />
              </TabPanel>
            </Tabs>
          )}
          <div className="flex min-h-0 shrink flex-col border-t border-line bg-surface px-4 py-3">
            <div className="flex min-h-0 w-full flex-col gap-3">
              {attention.length > 0 ? (
                <section
                  aria-label={messages.session.pinnedAttention}
                  className={cx(
                    'relative flex min-h-0 shrink flex-col gap-3 overflow-y-auto',
                    pinnedRoom.area,
                  )}
                >
                  {attention.map((item) => (
                    <AttentionCard
                      key={item.id}
                      item={item}
                      showOrigin={false}
                      pinned
                      fitted={attention.length === 1}
                      collapsible={view === FLOW_VIEW}
                      focusRequest={item.id === attentionToFocus ? location.key : null}
                    />
                  ))}
                </section>
              ) : null}
              <SessionNotices session={session} />
              {guided ? (
                <GuidedSessionRequests projectId={session.projectId} sessionId={session.id} />
              ) : null}
              <div data-tour="composer" className="shrink-0">
                <Composer
                  sessionId={session.id}
                  projectId={session.projectId}
                  working={session.state === 'working'}
                  compact={attention.length > 0 && !roomy}
                  engineChoice={engineChoice}
                />
              </div>
            </div>
          </div>
        </section>
        {panelBesideConversation ? (
          <aside
            aria-label={messages.session.panelTitle}
            className="flex w-panel shrink-0 flex-col border-l border-line bg-canvas"
          >
            {panel}
          </aside>
        ) : (
          <Dialog
            open={panelDrawerOpen}
            onOpenChange={setPanelDrawerOpen}
            title={messages.session.panelTitle}
            closeLabel={messages.close}
            placement="right"
            flush
          >
            {panel}
          </Dialog>
        )}
      </div>
    </TimingsContext>
  );
}

export function SessionPage() {
  const { sessionId } = useParams();
  if (sessionId === undefined) return null;
  return <SessionView key={sessionId} sessionId={sessionId} />;
}
