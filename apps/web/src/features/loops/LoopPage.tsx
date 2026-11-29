import { layoutFlow, loopFlow, loopStatus, openLoopQuestions } from '@crowd-control/core';
import type {
  Flow,
  FlowNode,
  LoopItemState,
  LoopLedger,
  LoopQuestion,
} from '@crowd-control/protocol';
import {
  Badge,
  Banner,
  Button,
  CloseIcon,
  cx,
  DeliverableIcon,
  EmptyState,
  type FlowNodeToReveal,
  FlowStateChip,
  FOCUS_RING,
  IconButton,
  inReadingOrder,
  NotFoundIcon,
  SkeletonRows,
  StoppedIcon,
  TextLink,
  Tooltip,
  WaitingIcon,
  WarningIcon,
} from '@crowd-control/ui';
import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { isNotFound, retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatRelativeTime } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { FLOW_WORDS } from '../flow/flowWords.ts';
import { FlowView } from '../flow/FlowView.tsx';
import { PresentationChoice } from '../flow/PresentationChoice.tsx';
import { useFlowPresentation } from '../flow/useFlowPresentation.ts';
import { ConcludeLoopDialog } from './ConcludeLoopDialog.tsx';
import { LoopModeMenu } from './LoopModeMenu.tsx';
import {
  limitsSentence,
  loopQueryKey,
  LOOPS_REFRESH_MS,
  loopsPath,
  nameBesideTheKey,
  openItemsOf,
  STATES_CLOSED,
} from './loopStatus.ts';
import { LoopStatusChip } from './LoopStatusChip.tsx';
import { PauseLoopDialog } from './PauseLoopDialog.tsx';
import { ResumeLoopDialog } from './ResumeLoopDialog.tsx';
import { type LoopActions, useLoopActions } from './useLoopActions.ts';

const QUESTIONS_SHOWN_WHOLE = 2;
const STATES_THAT_MOVE: readonly FlowNode['state'][] = ['running', 'waiting', 'ready'];
const STATES_STILL_OPEN: readonly FlowNode['state'][] = ['ready', 'blocked', 'pending'];

function itemLabel(node: FlowNode): string {
  const { itemNumber } = node.refs;
  return itemNumber === undefined ? node.label : messages.loops.item(itemNumber, node.label);
}

function laneName(lane: string | null): string {
  return lane ?? messages.flow.noLane;
}

function Region({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-dense font-semibold tracking-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function QuestionRow({ question, now }: { question: LoopQuestion; now: number }) {
  const asked = question.askedAt === null ? null : formatRelativeTime(question.askedAt, now);
  return (
    <li className="flex flex-col gap-1 px-4 py-3">
      <span className="text-dense wrap-break-word">{question.text}</span>
      <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
        {question.blocking ? <Badge tone="attention">{messages.loops.blocking}</Badge> : null}
        {asked === null ? null : (
          <span className="tabular-nums">{messages.loops.asked(asked)}</span>
        )}
      </span>
    </li>
  );
}

interface OpenQuestionsProps {
  questions: LoopQuestion[];
  now: number;
  loopWaits: boolean;
}

interface QuestionsShown {
  questions: LoopQuestion[];
  collapsed: boolean;
  loopWaits: boolean;
}

function questionsShown({ questions, collapsed, loopWaits }: QuestionsShown): LoopQuestion[] {
  if (!collapsed) return questions;
  const awaited = questions.find((question) => question.blocking) ?? questions[0];
  return loopWaits && awaited !== undefined ? [awaited] : [];
}

function OpenQuestions({ questions, now, loopWaits }: OpenQuestionsProps) {
  const [expanded, setExpanded] = useState(false);
  const many = questions.length > QUESTIONS_SHOWN_WHOLE;
  const shown = questionsShown({ questions, collapsed: many && !expanded, loopWaits });
  return (
    <Region title={messages.loops.questions}>
      {shown.length === 0 ? null : (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
          {shown.map((question) => (
            <QuestionRow key={question.text} question={question} now={now} />
          ))}
        </ul>
      )}
      {many ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-dense text-ink-muted">
          <span className="tabular-nums">
            {messages.loops.questionsSummary(
              questions.length,
              questions.filter((question) => question.blocking).length,
            )}
          </span>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            {expanded ? messages.loops.showFewerQuestions : messages.loops.showAllQuestions}
          </Button>
        </p>
      ) : null}
    </Region>
  );
}

interface ItemDetailProps {
  flow: Flow;
  node: FlowNode;
  actions: LoopActions;
  loopRuns: boolean;
  onClose: () => void;
}

function neededLabels(flow: Flow, node: FlowNode): string[] {
  return flow.edges.flatMap((edge) => {
    const needed =
      edge.kind === 'needs' && edge.to === node.id
        ? flow.nodes.find((other) => other.id === edge.from)
        : undefined;
    return needed ? [itemLabel(needed)] : [];
  });
}

function ItemFacts({ flow, node }: { flow: Flow; node: FlowNode }) {
  const needs = neededLabels(flow, node);
  return (
    <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-dense">
      <dt className="text-ink-muted">{messages.loops.detailState}</dt>
      <dd>
        <FlowStateChip state={node.state} words={FLOW_WORDS} />
      </dd>
      <dt className="text-ink-muted">{messages.loops.detailLane}</dt>
      <dd>{laneName(node.lane)}</dd>
      <dt className="text-ink-muted">{messages.loops.detailDependsOn}</dt>
      <dd className="wrap-break-word">
        {needs.length === 0 ? messages.loops.detailNothing : needs.join(', ')}
      </dd>
      {node.detail === null ? null : (
        <>
          <dt className="text-ink-muted">{messages.loops.detailBlocked}</dt>
          <dd className="wrap-break-word">{node.detail}</dd>
        </>
      )}
    </dl>
  );
}

interface ItemButtonsProps {
  node: FlowNode;
  itemNumber: string;
  actions: LoopActions;
  locked: boolean;
}

function ItemButtons({ node, itemNumber, actions, locked }: ItemButtonsProps) {
  const changing = actions.changing?.kind === 'item' ? actions.changing.state : null;
  const mark = (state: LoopItemState) => () => {
    actions.markItem(itemNumber, state);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATES_STILL_OPEN.includes(node.state) ? (
        <>
          <Button size="sm" disabled={locked} onClick={mark('done')}>
            {changing === 'done' ? messages.loops.changing : messages.loops.markDone}
          </Button>
          <Button size="sm" variant="ghost" disabled={locked} onClick={mark('dropped')}>
            {changing === 'dropped' ? messages.loops.changing : messages.loops.dropItem}
          </Button>
        </>
      ) : null}
      {STATES_CLOSED.includes(node.state) ? (
        <Button size="sm" disabled={locked} onClick={mark('open')}>
          {changing === 'open' ? messages.loops.changing : messages.loops.reopenItem}
        </Button>
      ) : null}
    </div>
  );
}

function ItemDetail({ flow, node, actions, loopRuns, onClose }: ItemDetailProps) {
  const headingId = useId();
  const panel = useRef<HTMLElement>(null);
  const { itemNumber } = node.refs;
  const locked = loopRuns || actions.changing !== null;

  useEffect(() => {
    panel.current?.focus();
  }, [node.id]);

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="relative flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
    >
      <p className="text-xs font-semibold tracking-label text-ink-muted uppercase">
        {messages.loops.detailTitle}
      </p>
      <h2 id={headingId} className="pr-10 text-dense font-semibold tracking-title wrap-break-word">
        {itemLabel(node)}
      </h2>
      <ItemFacts flow={flow} node={node} />
      {itemNumber === undefined ? null : (
        <ItemButtons node={node} itemNumber={itemNumber} actions={actions} locked={locked} />
      )}
      {actions.failed && actions.changing === null ? (
        <FailureNotice summary={messages.loops.changeFailed} error={actions.error} />
      ) : null}
      <IconButton
        label={messages.loops.detailClose}
        className="absolute top-2 right-2"
        onClick={onClose}
      >
        <CloseIcon size="button" />
      </IconButton>
    </section>
  );
}

type Asking = 'conclude' | 'pause' | 'resume' | null;
type Status = ReturnType<typeof loopStatus>;

interface LoopPart {
  ledger: LoopLedger;
  status: Status;
  now: number;
  actions: LoopActions;
}

function PauseOrResume({ status, onAsk }: { status: Status; onAsk: (asking: Asking) => void }) {
  const running = status.kind === 'running';
  if (status.kind === 'waiting' || status.kind === 'paused') {
    return (
      <Button
        size="sm"
        onClick={() => {
          onAsk('resume');
        }}
      >
        {messages.loops.resume}
      </Button>
    );
  }
  if (!running && status.kind !== 'stalled' && status.kind !== 'other') return null;
  return (
    <Button
      size="sm"
      disabled={running}
      onClick={() => {
        onAsk('pause');
      }}
    >
      {messages.loops.pause}
    </Button>
  );
}

function ConcludeOrReopen({
  status,
  actions,
  onAsk,
}: LoopPart & { onAsk: (asking: Asking) => void }) {
  if (status.kind === 'done') {
    return (
      <Button
        size="sm"
        disabled={actions.changing !== null}
        onClick={() => {
          actions.setStatus('paused');
        }}
      >
        {actions.changing?.kind === 'status' ? messages.loops.changing : messages.loops.reopen}
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      disabled={status.kind === 'running'}
      onClick={() => {
        onAsk('conclude');
      }}
    >
      {messages.loops.conclude}
    </Button>
  );
}

function modesShown(ledger: LoopLedger, status: Status): boolean {
  return status.kind !== 'done' && (ledger.modes ?? []).length > 0;
}

function LoopMeta({ ledger, status, now }: LoopPart) {
  const lastTick = ledger.lastTick === null ? null : formatRelativeTime(ledger.lastTick, now);
  const report =
    ledger.reportUrl !== null && isExternalHref(ledger.reportUrl) ? ledger.reportUrl : null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-dense text-ink-muted">
      <LoopStatusChip loop={ledger} now={now} />
      {modesShown(ledger, status) ? null : <Badge>{messages.loops.mode(ledger.mode)}</Badge>}
      <span>{limitsSentence(ledger.limits)}</span>
      {lastTick === null ? null : (
        <span className="tabular-nums">{messages.loops.lastTick(lastTick)}</span>
      )}
      {report === null ? null : (
        <TextLink href={report} target="_blank" rel="noopener noreferrer">
          <DeliverableIcon size="small" />
          {messages.loops.report}
        </TextLink>
      )}
    </p>
  );
}

function LoopHeader(props: LoopPart & { onAsk: (asking: Asking) => void }) {
  const { ledger, status, actions, onAsk } = props;
  const name = nameBesideTheKey(ledger);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-64 flex-col">
          {name === null ? null : (
            <p className="font-mono text-xs text-ink-muted">{ledger.scope}</p>
          )}
          <Tooltip content={ledger.title}>
            <h1 className="line-clamp-2 text-sm font-semibold tracking-title wrap-break-word">
              {name ?? ledger.scope}
            </h1>
          </Tooltip>
        </div>
        <span className="flex flex-wrap items-center gap-2">
          <PauseOrResume status={status} onAsk={onAsk} />
          {modesShown(ledger, status) ? (
            <LoopModeMenu ledger={ledger} actions={actions} locked={status.kind === 'running'} />
          ) : null}
          <ConcludeOrReopen {...props} />
        </span>
      </div>
      <LoopMeta {...props} />
    </div>
  );
}

function LoopBanners({
  ledger,
  status,
  now,
  actions,
  selected,
}: LoopPart & { selected: FlowNode | null }) {
  const stalledSince = status.since === null ? null : formatRelativeTime(status.since, now);
  return (
    <>
      {status.kind === 'waiting' ? (
        <Banner tone="attention" role="status" icon={<WaitingIcon active />}>
          {messages.loops.paused}
        </Banner>
      ) : null}
      {status.kind === 'stalled' ? (
        <Banner tone="neutral" role="status" icon={<StoppedIcon />}>
          {stalledSince === null
            ? messages.loops.stalledNoTick
            : messages.loops.stalled(stalledSince)}
        </Banner>
      ) : null}
      {status.kind === 'running' ? (
        <p className="text-dense text-ink-muted">{messages.loops.runningHint}</p>
      ) : null}
      {actions.failed && actions.changing === null && selected === null ? (
        <FailureNotice summary={messages.loops.changeFailed} error={actions.error} />
      ) : null}
      {ledger.unreadableLines > 0 ? (
        <Banner tone="neutral" icon={<WarningIcon active />}>
          {messages.loops.unreadable(ledger.unreadableLines)}
        </Banner>
      ) : null}
    </>
  );
}

function ReadyNow({ ready, onChoose }: { ready: FlowNode[]; onChoose: (node: FlowNode) => void }) {
  if (ready.length === 0) return null;
  return (
    <Region title={messages.loops.readyNow}>
      <ul className="flex flex-wrap gap-2">
        {ready.map((node) => (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => {
                onChoose(node);
              }}
              className={cx(
                'rounded-sm bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent-ink',
                'transition-colors duration-150 hover:brightness-110 max-shell:min-h-11 max-shell:px-3',
                FOCUS_RING,
              )}
            >
              {itemLabel(node)}
            </button>
          </li>
        ))}
      </ul>
    </Region>
  );
}

function useItemSelection() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<FlowNodeToReveal | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const revealCount = useRef(0);
  const goTo = (node: FlowNode) => {
    revealCount.current += 1;
    setReveal({ nodeId: node.id, request: String(revealCount.current) });
  };
  const select = (node: FlowNode) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedId(node.id);
  };
  const close = () => {
    setSelectedId(null);
    opener.current?.focus();
  };
  return { selectedId, reveal, goTo, select, close };
}

type ItemSelection = ReturnType<typeof useItemSelection>;

interface LoopFlowProps {
  flow: Flow;
  firstThatMoves: FlowNode | undefined;
  selected: FlowNode | null;
  selection: ItemSelection;
  actions: LoopActions;
  running: boolean;
}

function LoopFlow({ flow, firstThatMoves, selected, selection, actions, running }: LoopFlowProps) {
  const view = useFlowPresentation();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {firstThatMoves === undefined ? null : (
          <Button
            variant="ghost"
            onClick={() => {
              selection.goTo(firstThatMoves);
            }}
          >
            {messages.loops.goToActive}
          </Button>
        )}
        {view.canChoose ? (
          <PresentationChoice value={view.presentation} onChange={view.choose} />
        ) : null}
      </div>
      <div
        className={
          view.presentation === 'graph'
            ? 'flex min-h-graph flex-1 flex-col overflow-hidden rounded-lg border border-line bg-canvas'
            : ''
        }
      >
        <FlowView
          flow={flow}
          presentation={view.presentation}
          graphLabel={messages.loops.graphLabel}
          listLabel={messages.loops.itemsLabel}
          selectedId={selection.selectedId}
          onSelect={selection.select}
          nodeLabel={itemLabel}
          laneLabel={laneName}
          reveal={selection.reveal}
        />
      </div>
      {selected === null ? null : (
        <ItemDetail
          flow={flow}
          node={selected}
          actions={actions}
          loopRuns={running}
          onClose={selection.close}
        />
      )}
    </div>
  );
}

interface LoopDialogsProps {
  asking: Asking;
  projectId: string;
  ledger: LoopLedger;
  flow: Flow;
  running: boolean;
  onClose: () => void;
}

function LoopDialogs({ asking, projectId, ledger, flow, running, onClose }: LoopDialogsProps) {
  const loop = { projectId, scope: ledger.scope, title: ledger.title, onClose };
  if (asking === 'pause') return <PauseLoopDialog {...loop} />;
  if (asking === 'resume') {
    return (
      <ResumeLoopDialog
        {...loop}
        itemsInProgress={flow.nodes.filter((node) => node.state === 'running').length}
      />
    );
  }
  if (asking === 'conclude') {
    return <ConcludeLoopDialog {...loop} openItems={openItemsOf(ledger)} running={running} />;
  }
  return null;
}

interface LoopBodyProps {
  projectId: string;
  ledger: LoopLedger;
  now: number;
}

function LoopBody({ projectId, ledger, now }: LoopBodyProps) {
  const actions = useLoopActions(projectId, ledger.scope);
  const flow = useMemo(() => loopFlow(ledger), [ledger]);
  const inOrder = useMemo(() => inReadingOrder(flow.nodes, layoutFlow(flow)), [flow]);
  const status = loopStatus(ledger, new Date(now));
  const questions = openLoopQuestions(ledger);
  const selection = useItemSelection();
  const [asking, setAsking] = useState<Asking>(null);
  const selected = flow.nodes.find((node) => node.id === selection.selectedId) ?? null;
  const running = status.kind === 'running';
  const part: LoopPart = { ledger, status, now, actions };

  return (
    <>
      <LoopHeader {...part} onAsk={setAsking} />
      <LoopBanners {...part} selected={selected} />
      {questions.length === 0 ? null : (
        <OpenQuestions questions={questions} now={now} loopWaits={status.kind === 'waiting'} />
      )}
      <ReadyNow
        ready={inOrder.filter((node) => node.state === 'ready')}
        onChoose={(node) => {
          selection.select(node);
          selection.goTo(node);
        }}
      />
      <LoopFlow
        flow={flow}
        firstThatMoves={inOrder.find((node) => STATES_THAT_MOVE.includes(node.state))}
        selected={selected}
        selection={selection}
        actions={actions}
        running={running}
      />
      <LoopDialogs
        asking={asking}
        projectId={projectId}
        ledger={ledger}
        flow={flow}
        running={running}
        onClose={() => {
          setAsking(null);
        }}
      />
    </>
  );
}

interface LoopContentProps {
  projectId: string;
  loop: UseQueryResult<LoopLedger, unknown>;
  now: number;
}

function LoopContent({ projectId, loop, now }: LoopContentProps) {
  if (loop.isError && isNotFound(loop.error)) {
    return <EmptyState icon={<NotFoundIcon />} title={messages.loops.notFound} />;
  }
  if (loop.data !== undefined)
    return <LoopBody projectId={projectId} ledger={loop.data} now={now} />;
  if (loop.isError) {
    return (
      <FailureNotice
        summary={messages.loops.loadFailed}
        error={loop.error}
        onRetry={() => {
          void loop.refetch();
        }}
      />
    );
  }
  return <SkeletonRows label={messages.loops.loading} rows={5} />;
}

function LoopOfProject({ projectId, scope }: { projectId: string; scope: string }) {
  const client = useApiClient();
  const loop = useQuery({
    queryKey: loopQueryKey(projectId, scope),
    queryFn: () => client.loop(projectId, scope),
    refetchInterval: LOOPS_REFRESH_MS,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const now = useNow() ?? loop.dataUpdatedAt;
  useDocumentTitle(loop.data?.title ?? scope);

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-6xl flex-col gap-4 px-4 py-6">
        <TextLink asChild className="self-start text-dense max-shell:min-h-11">
          <Link to={loopsPath(projectId)}>{messages.loops.backToList}</Link>
        </TextLink>
        <LoopContent projectId={projectId} loop={loop} now={now} />
      </div>
    </div>
  );
}

export function LoopPage() {
  const { projectId, scope } = useParams();
  if (projectId === undefined || scope === undefined) return null;
  return <LoopOfProject key={`${projectId}:${scope}`} projectId={projectId} scope={scope} />;
}
