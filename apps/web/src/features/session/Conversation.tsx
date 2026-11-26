import {
  agentOfToolUse,
  agentTimingKey,
  type NoticeCode,
  type TranscriptItem,
  type TranscriptState,
} from '@crowd-control/core';
import {
  type Account,
  INTERRUPTED_OUTCOME,
  liveTextKey,
  type NoticeLevel,
  USAGE_LIMIT_OUTCOME,
} from '@crowd-control/protocol';
import {
  ActionsIcon,
  Banner,
  Button,
  WarningIcon,
  CheckIcon,
  Collapsible,
  CompactedIcon,
  ConversationIcon,
  cx,
  DetailsIcon,
  EmptyState,
  FailedIcon,
  HistoryIcon,
  type IconProps,
  JumpToEndIcon,
  PulseDot,
  RateLimitIcon,
  ScrollArea,
  StoppedIcon,
  SubagentIcon,
  ThinkingIcon,
  TONE_RAIL_CLASSES,
} from '@crowd-control/ui';
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
} from 'react';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { AttachmentThumbnails } from '../../components/AttachmentThumbnails.tsx';
import { Markdown } from '../../components/Markdown.tsx';
import { AgentStatusChip } from '../../components/stateChips.tsx';
import {
  activitySpokenText,
  type ActivityWords,
  activityWords,
  countsItsOwnTime,
  plainActivityWords,
  plainToolActivityWords,
  saysTheAgentWorks,
  toolActivityWords,
} from '../../lib/activityText.ts';
import { identityOfAgent } from '../../lib/agentIdentity.ts';
import { AGENT_TONES } from '../../lib/agentTone.ts';
import { formatClock, formatCost, formatDuration } from '../../lib/format.ts';
import { plainFailures, plainProgress } from '../../lib/plainProgress.ts';
import { useGuidedMode } from '../../lib/useGuidedMode.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { accountChangeSentence, allExhaustedSentence } from '../accounts/accountWords.ts';
import { usePanelStore } from '../../panelContext.ts';
import type { SessionActivity } from '../../store/panelStore.ts';
import {
  type ConversationNode,
  conversationSegments,
  conversationTree,
  isToldElsewhere,
} from './conversationTree.ts';
import { RunForecast } from '../timings/RunForecast.tsx';
import { DeliverableCard } from './DeliverableCard.tsx';
import { LoopFinishedCard } from './LoopFinishedCard.tsx';
import { toolIconOf } from './toolIcon.ts';
import { clippedLines, type PreviewBlock, type PreviewKind, toolPreview } from './toolPreview.ts';
import { toolSummary } from './toolSummary.ts';
import { useStickToBottom } from './useStickToBottom.ts';

type ItemOf<Kind extends TranscriptItem['kind']> = Extract<TranscriptItem, { kind: Kind }>;

const JSON_INDENT = 2;
const OUTPUT_PREVIEW_LINES = 8;
const LABEL_CLASSES = 'text-xs font-medium text-ink-muted';
const MS_PER_SECOND = 1000;
const HISTORY_COUNTS = /^(\d+)\/(\d+)$/;

const ITEMS_ATTRIBUTE = 'data-conversation-items';
const ID_SEPARATOR = '\u0000';
const REVEALABLE_CLASSES =
  'flex flex-col rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus';

function holderOf(container: HTMLElement, itemId: string): HTMLElement | null {
  const holders = [...container.querySelectorAll<HTMLElement>(`[${ITEMS_ATTRIBUTE}]`)];
  return (
    holders.find((holder) =>
      (holder.getAttribute(ITEMS_ATTRIBUTE) ?? '').split(ID_SEPARATOR).includes(itemId),
    ) ?? null
  );
}

export interface ItemToReveal {
  itemId: string;
  request: string;
}

const NO_TOOL_SECONDS: Partial<Record<string, number>> = {};

const ToolSecondsContext = createContext(NO_TOOL_SECONDS);

const PREVIEW_CLASSES: Record<PreviewKind, string> = {
  code: 'font-mono text-dense text-ink',
  removed: 'border-l-2 border-danger pl-2 font-mono text-dense text-danger-ink',
  added: 'border-l-2 border-success pl-2 font-mono text-dense text-success-ink',
  text: 'font-sans text-sm text-ink',
};

function UserMessage({ item }: { item: ItemOf<'user'> }) {
  return (
    <article className="flex flex-col gap-2 self-end rounded-lg bg-accent-soft px-4 py-3 sm:max-w-5/6">
      <p className="flex items-baseline gap-2 text-xs text-ink-muted">
        <span className="font-semibold text-accent-ink">{messages.session.you}</span>
        <span className="tabular-nums">{formatClock(item.at)}</span>
      </p>
      {item.text === '' ? null : (
        <p className="text-prose wrap-break-word whitespace-pre-wrap">{item.text}</p>
      )}
      <AttachmentThumbnails attachments={item.attachments} />
    </article>
  );
}

function ThinkingBlock({ item }: { item: ItemOf<'thinking'> }) {
  return (
    <Collapsible
      triggerClassName="min-h-7 text-dense text-ink-muted"
      contentClassName="pt-1 pl-6"
      summary={
        <span className="inline-flex items-center gap-1.5">
          <ThinkingIcon />
          {messages.session.thinking}
        </span>
      }
    >
      <p className="text-sm wrap-break-word whitespace-pre-wrap text-pretty text-ink-muted">
        {item.text}
      </p>
    </Collapsible>
  );
}

function RawSection({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={LABEL_CLASSES}>{label}</span>
      <ScrollArea label={label} className="rounded-md bg-canvas" viewportClassName="max-h-64">
        <pre className="p-2.5 font-mono text-xs break-all whitespace-pre-wrap">{text}</pre>
      </ScrollArea>
    </div>
  );
}

function Preview({ blocks }: { blocks: PreviewBlock[] }) {
  return blocks.map((block, index) => (
    <div key={index} className="flex flex-col gap-1">
      {block.label === null ? null : <span className={LABEL_CLASSES}>{block.label}</span>}
      <pre className={cx('break-all whitespace-pre-wrap', PREVIEW_CLASSES[block.kind])}>
        {block.text}
      </pre>
    </div>
  ));
}

function ToolState({ item }: { item: ItemOf<'tool'> }) {
  const seconds = useContext(ToolSecondsContext)[item.id];
  if (item.status === 'running') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-muted tabular-nums">
        {seconds === undefined ? null : messages.activity.toolSeconds(Math.round(seconds))}
        <PulseDot label={messages.session.toolRunning} className="text-accent-ink" />
      </span>
    );
  }
  if (item.status === 'done') {
    const elapsed =
      item.finishedAt === null ? null : Date.parse(item.finishedAt) - Date.parse(item.at);
    return elapsed === null || Number.isNaN(elapsed) ? null : (
      <span className="shrink-0 text-xs text-ink-muted tabular-nums">
        {formatDuration(elapsed)}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-danger-ink">
      <FailedIcon size="small" />
      {messages.session.toolFailed}
    </span>
  );
}

function ToolDetails({ item }: { item: ItemOf<'tool'> }) {
  return (
    <Collapsible
      triggerClassName="min-h-7 text-xs text-ink-muted"
      contentClassName="flex flex-col gap-2 pt-1"
      summary={messages.session.toolDetails}
    >
      <RawSection
        label={messages.session.toolInput}
        text={JSON.stringify(item.input, null, JSON_INDENT)}
      />
      {item.status === 'running' ? null : (
        <RawSection
          label={messages.session.toolOutput}
          text={item.output === '' ? messages.session.toolNoOutput : item.output}
        />
      )}
      {item.truncated ? (
        <p className="flex items-center gap-1.5 text-xs text-ink-muted">
          <WarningIcon size="small" />
          {messages.session.outputTruncated}
        </p>
      ) : null}
    </Collapsible>
  );
}

function OutputPreview({ item }: { item: ItemOf<'tool'> }) {
  if (item.status === 'running' || item.output === '') return null;
  return (
    <pre
      className={cx(
        'font-mono text-xs break-all whitespace-pre-wrap',
        item.status === 'failed' ? 'text-danger-ink' : 'text-ink-muted',
      )}
    >
      {clippedLines(item.output, OUTPUT_PREVIEW_LINES)}
    </pre>
  );
}

function ToolLine({ item }: { item: ItemOf<'tool'> }) {
  const summary = toolSummary(item.name, item.input);
  return (
    <Collapsible
      triggerClassName="min-h-8 rounded-md px-1.5 transition-colors duration-150 hover:bg-raised max-shell:min-h-11"
      contentClassName="ml-3.5 flex flex-col gap-2 border-l border-line py-1.5 pl-4"
      summary={
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {createElement(toolIconOf(item.name), { className: 'text-ink-muted' })}
          <span
            title={summary}
            className="min-w-0 flex-1 truncate font-mono text-dense text-ink-muted"
          >
            {summary}
          </span>
          <ToolState item={item} />
        </span>
      }
    >
      <Preview blocks={toolPreview(item.name, item.input)} />
      <OutputPreview item={item} />
      <ToolDetails item={item} />
    </Collapsible>
  );
}

interface NodesProps {
  nodes: ConversationNode[];
  transcript: TranscriptState;
}

function ActionGroup({ nodes }: { nodes: ConversationNode[] }) {
  const tools = nodes.flatMap((node) => (node.item.kind === 'tool' ? [node.item] : []));
  const last = tools.at(-1);
  const failed = tools.filter((tool) => tool.status === 'failed').length;
  return (
    <div className="flex flex-col">
      <Collapsible
        triggerClassName="min-h-8 rounded-md px-1.5 text-dense text-ink-muted transition-colors duration-150 hover:bg-raised max-shell:min-h-11"
        contentClassName="flex flex-col"
        summary={
          <span className="inline-flex items-center gap-2">
            <ActionsIcon />
            <span className="tabular-nums">{messages.session.actions(tools.length)}</span>
            {failed > 0 ? (
              <span className="inline-flex items-center gap-1 text-danger-ink tabular-nums">
                <FailedIcon size="small" />
                {messages.session.failedActions(failed)}
              </span>
            ) : null}
          </span>
        }
      >
        {tools.slice(0, -1).map((tool) => (
          <ToolLine key={tool.id} item={tool} />
        ))}
      </Collapsible>
      {last ? <ToolLine item={last} /> : null}
    </div>
  );
}

function SubagentBlock({
  node,
  transcript,
  item,
}: {
  node: ConversationNode;
  transcript: TranscriptState;
  item: ItemOf<'tool'>;
}) {
  const profiles = usePanelStore((state) => state.workspace.settings.profiles);
  const agent = agentOfToolUse(transcript, item.id);
  const rail = agent === null ? 'border-line-strong' : TONE_RAIL_CLASSES[AGENT_TONES[agent.status]];
  return (
    <div className={cx('border-l-2 pl-3', rail)}>
      <Collapsible
        triggerClassName="items-start py-1 max-shell:min-h-11"
        contentClassName="mt-1 flex flex-col gap-3 rounded-md bg-raised p-3"
        summary={
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-center gap-2">
              <SubagentIcon className="text-ink-muted" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {toolSummary(item.name, item.input)}
              </span>
              {agent === null ? (
                <ToolState item={item} />
              ) : (
                <AgentStatusChip status={agent.status} />
              )}
            </span>
            {agent === null ? null : (
              <AgentIdentityLine identity={identityOfAgent(agent, profiles)} />
            )}
            {agent?.status === 'running' ? (
              <RunForecast
                timingKey={agentTimingKey(agent.agentType)}
                startedAt={agent.startedAt}
              />
            ) : null}
          </span>
        }
      >
        <section aria-label={messages.session.agentActivity} className="flex flex-col gap-3">
          {node.children.length === 0 ? (
            <p className="text-dense text-ink-muted">{messages.session.agentNoActivity}</p>
          ) : (
            <ConversationNodes nodes={node.children} transcript={transcript} />
          )}
        </section>
        <Preview blocks={toolPreview(item.name, item.input)} />
        <ToolDetails item={item} />
      </Collapsible>
    </div>
  );
}

function GuidedTurnSeparator({ item }: { item: ItemOf<'turn'> }) {
  if (item.isError) {
    return (
      <Banner tone="danger" icon={<FailedIcon />}>
        <p className="font-medium">{messages.guided.turnFailed}</p>
      </Banner>
    );
  }
  const interrupted = item.outcome === INTERRUPTED_OUTCOME;
  const Icon = interrupted ? StoppedIcon : CheckIcon;
  return (
    <div className="flex items-center gap-3 text-xs text-ink-muted">
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      <span className="inline-flex items-center gap-1.5">
        <Icon size="small" />
        {interrupted ? messages.guided.turnStopped : messages.guided.turnDone}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  );
}

function PlainProgressLine({ tools }: { tools: ItemOf<'tool'>[] }) {
  const failures = plainFailures(tools);
  const running = tools.some((tool) => tool.status === 'running');
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1.5 text-dense text-ink-muted">
      <ActionsIcon />
      <span>{plainProgress(tools)}</span>
      {failures === null ? null : (
        <span className="inline-flex items-center gap-1 text-danger-ink">
          <FailedIcon size="small" />
          {failures}
        </span>
      )}
      {running ? (
        <PulseDot label={messages.session.toolRunning} className="text-accent-ink" />
      ) : null}
    </p>
  );
}

function GuidedHelper({ transcript, item }: { transcript: TranscriptState; item: ItemOf<'tool'> }) {
  const agent = agentOfToolUse(transcript, item.id);
  const rail = agent === null ? 'border-line-strong' : TONE_RAIL_CLASSES[AGENT_TONES[agent.status]];
  return (
    <div className={cx('flex flex-col gap-1 border-l-2 py-1 pl-3', rail)}>
      <span className="flex flex-wrap items-center gap-2">
        <SubagentIcon className="text-ink-muted" />
        <span className="min-w-0 flex-1 text-sm font-medium wrap-break-word">
          {messages.guided.helper(toolSummary(item.name, item.input))}
        </span>
        {agent === null ? <ToolState item={item} /> : <AgentStatusChip status={agent.status} />}
      </span>
      {agent?.status === 'running' ? (
        <RunForecast timingKey={agentTimingKey(agent.agentType)} startedAt={agent.startedAt} />
      ) : null}
    </div>
  );
}

function TurnSeparator({ item }: { item: ItemOf<'turn'> }) {
  if (item.isError) {
    return (
      <Banner tone="danger" icon={<FailedIcon />}>
        <p className="font-medium">{messages.session.turnFailed}</p>
        {item.result === '' ? null : (
          <p className="text-xs wrap-break-word whitespace-pre-wrap">{item.result}</p>
        )}
      </Banner>
    );
  }
  if (item.outcome === USAGE_LIMIT_OUTCOME) {
    return (
      <div className="flex items-center gap-3 text-xs text-ink-muted">
        <span aria-hidden="true" className="h-px flex-1 bg-line" />
        <span className="inline-flex flex-wrap items-center justify-center gap-1.5 text-center">
          <StoppedIcon size="small" />
          {messages.accounts.turnStoppedByLimit}
        </span>
        <span aria-hidden="true" className="h-px flex-1 bg-line" />
      </div>
    );
  }
  const interrupted = item.outcome === INTERRUPTED_OUTCOME;
  const Icon = interrupted ? StoppedIcon : CheckIcon;
  return (
    <div className="flex items-center gap-3 text-xs text-ink-muted">
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      <span className="inline-flex flex-wrap items-center justify-center gap-1.5 tabular-nums">
        <Icon size="small" />
        {interrupted ? messages.session.turnInterrupted : messages.session.turnFinished}
        <span aria-hidden="true">·</span>
        {formatDuration(item.durationMs)}
        <span aria-hidden="true">·</span>
        {formatCost(item.costUsd)}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  );
}

interface NoticeCopy {
  summary: string;
  detail: string | null;
}

function historyImportedText(counts: string): string {
  const [, shown, total] = HISTORY_COUNTS.exec(counts) ?? [];
  return shown === undefined || total === undefined
    ? messages.session.noticeHistoryImportedUnknown
    : messages.session.noticeHistoryImported(Number(shown), Number(total));
}

function rateLimitText(resetsAt: string | null): string {
  const summary = messages.session.noticeRateLimited;
  return resetsAt === null ? summary : `${summary} ${messages.session.rateLimitResets(resetsAt)}`;
}

function noticeCopy(
  item: ItemOf<'notice'>,
  accounts: Readonly<Record<string, Account>>,
): NoticeCopy {
  const detail = item.detail === '' ? null : item.detail;
  switch (item.code) {
    case 'account_changed':
      return item.accountChange === undefined
        ? { summary: messages.session.noticeEngineMessage, detail }
        : { summary: accountChangeSentence(item.accountChange, accounts), detail: null };
    case 'accounts_exhausted':
      return { summary: allExhaustedSentence(item.detail), detail: null };
    case 'compacted':
      return { summary: messages.session.noticeCompacted, detail: null };
    case 'failed':
      return { summary: messages.session.noticeFailed, detail };
    case 'rate_limited':
      return { summary: rateLimitText(formatClock(item.detail)), detail: null };
    case 'model_fallback':
      return { summary: messages.session.noticeModelFallback(item.detail), detail: null };
    case 'model_refusal':
      return { summary: messages.session.noticeModelRefusal, detail };
    case 'memory_recalled':
      return {
        summary: messages.session.noticeMemoryRecalled(Number.parseInt(item.detail, 10) || 0),
        detail: null,
      };
    case 'compaction_failed':
      return { summary: messages.session.noticeCompactionFailed, detail };
    case 'command_output':
      return { summary: messages.session.noticeCommandOutput, detail };
    case 'engine_message':
      return { summary: messages.session.noticeEngineMessage, detail };
    case 'history_imported':
      return { summary: historyImportedText(item.detail), detail: null };
    case 'mode_not_applied':
      return {
        summary: messages.session.noticeModeNotApplied(messages.permissionModeLabel(item.detail)),
        detail: null,
      };
  }
  return { summary: messages.session.noticeEngineMessage, detail };
}

type ConceptIcon = (props: IconProps) => ReactNode;

const NOTICE_ICONS: Partial<Record<NoticeCode, ConceptIcon>> = {
  compacted: CompactedIcon,
  rate_limited: RateLimitIcon,
  history_imported: HistoryIcon,
};

const LEVEL_ICONS: Record<NoticeLevel, ConceptIcon> = {
  info: DetailsIcon,
  warning: WarningIcon,
  error: FailedIcon,
};

function NoticeBanner({ item }: { item: ItemOf<'notice'> }) {
  const accounts = usePanelStore((state) => state.workspace.accounts);
  const { summary, detail } = noticeCopy(item, accounts);
  const Icon = NOTICE_ICONS[item.code] ?? LEVEL_ICONS[item.level];
  return (
    <Banner
      tone={item.level === 'error' ? 'danger' : 'neutral'}
      icon={<Icon active={item.level === 'warning'} />}
    >
      <p className={detail === null ? '' : 'font-medium'}>{summary}</p>
      {detail === null ? null : (
        <p className="text-xs wrap-break-word whitespace-pre-wrap">{detail}</p>
      )}
    </Banner>
  );
}

function ConversationItem({
  node,
  transcript,
}: {
  node: ConversationNode;
  transcript: TranscriptState;
}) {
  const guided = useGuidedMode();
  const { item } = node;
  if (guided) {
    if (item.kind === 'tool') {
      return spawnsAgent(node, transcript) ? (
        <GuidedHelper transcript={transcript} item={item} />
      ) : (
        <PlainProgressLine tools={[item]} />
      );
    }
    if (item.kind === 'turn') return <GuidedTurnSeparator item={item} />;
  }
  switch (item.kind) {
    case 'user':
      return <UserMessage item={item} />;
    case 'assistant':
      return <Markdown text={item.text} />;
    case 'thinking':
      return <ThinkingBlock item={item} />;
    case 'tool':
      return spawnsAgent(node, transcript) ? (
        <SubagentBlock node={node} transcript={transcript} item={item} />
      ) : (
        <ToolLine item={item} />
      );
    case 'deliverable':
      return <DeliverableCard deliverable={item.deliverable} isUpdate={item.isUpdate} />;
    case 'loop_finished':
      return <LoopFinishedCard loop={item.loop} />;
    case 'turn':
      return <TurnSeparator item={item} />;
    case 'notice':
      return <NoticeBanner item={item} />;
  }
}

function spawnsAgent(node: ConversationNode, transcript: TranscriptState): boolean {
  return node.children.length > 0 || agentOfToolUse(transcript, node.item.id) !== null;
}

function ConversationNodes({ nodes, transcript }: NodesProps) {
  const guided = useGuidedMode();
  const shown = guided ? nodes.filter((node) => node.item.kind !== 'thinking') : nodes;
  const segments = conversationSegments(shown, (node) => spawnsAgent(node, transcript));
  return segments.map((segment) =>
    segment.kind === 'actions' ? (
      <div
        key={`actions:${segment.nodes[0]?.item.id ?? ''}`}
        {...{ [ITEMS_ATTRIBUTE]: segment.nodes.map((node) => node.item.id).join(ID_SEPARATOR) }}
        className={REVEALABLE_CLASSES}
      >
        {guided ? (
          <PlainProgressLine
            tools={segment.nodes.flatMap((node) => (node.item.kind === 'tool' ? [node.item] : []))}
          />
        ) : (
          <ActionGroup nodes={segment.nodes} />
        )}
      </div>
    ) : (
      <div
        key={`${segment.node.item.kind}:${segment.node.item.id}`}
        {...{ [ITEMS_ATTRIBUTE]: segment.node.item.id }}
        className={REVEALABLE_CLASSES}
      >
        <ConversationItem node={segment.node} transcript={transcript} />
      </div>
    ),
  );
}

interface StatusLineProps {
  activity: SessionActivity | undefined;
  workingSince: string | null;
  runningTool: ItemOf<'tool'> | null;
}

interface Status extends ActivityWords {
  alive: boolean;
  spoken: string;
  since: number | null;
}

function statusOf(
  { activity, workingSince, runningTool }: StatusLineProps,
  now: number | null,
  guided: boolean,
) {
  const latest = activity?.latest ?? null;
  if (activity && latest !== null) {
    return {
      ...(guided ? plainActivityWords(latest) : activityWords(latest)),
      alive: saysTheAgentWorks(latest),
      spoken: activitySpokenText(latest),
      since: countsItsOwnTime(latest) ? null : activity.since,
    } satisfies Status;
  }
  if (workingSince === null) return null;
  if (runningTool !== null) {
    const started = Date.parse(runningTool.at);
    const seconds =
      now === null || Number.isNaN(started) ? 0 : Math.max(0, (now - started) / MS_PER_SECOND);
    return {
      ...(guided
        ? plainToolActivityWords(runningTool.name, seconds)
        : toolActivityWords(runningTool.name, seconds)),
      alive: true,
      spoken: messages.activity.toolName(runningTool.name),
      since: null,
    } satisfies Status;
  }
  return {
    words: messages.session.stillThinking,
    figures: null,
    alive: true,
    spoken: messages.session.stillThinking,
    since: Date.parse(workingSince),
  } satisfies Status;
}

function StatusLine(props: StatusLineProps) {
  const now = useNow();
  const guided = useGuidedMode();
  const status = statusOf(props, now, guided);
  if (status === null) return null;
  const { since } = status;
  const elapsed =
    since === null || now === null || Number.isNaN(since) ? null : Math.max(0, now - since);
  return (
    <div className="flex items-center gap-2 px-1.5 text-dense text-ink-muted">
      <PulseDot className="text-accent-ink" />
      <p aria-hidden="true" className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className={cx('wrap-break-word', status.alive && 'text-shimmer')}>
          {status.words}
        </span>
        {status.figures === null ? null : <span className="tabular-nums">{status.figures}</span>}
        {elapsed === null ? null : <span className="tabular-nums">{formatDuration(elapsed)}</span>}
      </p>
      <p role="status" className="sr-only">
        {status.spoken}
      </p>
    </div>
  );
}

export interface ConversationProps {
  transcript: TranscriptState;
  workingSince?: string | null;
  reveal?: ItemToReveal | null;
}

export function Conversation({
  transcript,
  workingSince = null,
  reveal = null,
}: ConversationProps) {
  const nodes = useMemo(() => conversationTree(transcript.items), [transcript.items]);
  const { viewportRef, contentRef, atBottom, atTop, onScroll, jumpToEnd } = useStickToBottom(
    transcript.items,
  );
  const activity = usePanelStore((state) => state.activity[transcript.sessionId]);
  const liveText = usePanelStore(
    (state) =>
      state.liveText[
        liveTextKey({ sessionId: transcript.sessionId, agentToolUseId: null, kind: 'text' })
      ],
  );
  const runningTool = useMemo(() => {
    const running = transcript.items.findLast(
      (item) => item.kind === 'tool' && item.status === 'running' && !isToldElsewhere(item),
    );
    return running?.kind === 'tool' ? running : null;
  }, [transcript.items]);
  const toolSeconds = activity?.toolSeconds ?? NO_TOOL_SECONDS;
  const revealedItemId = reveal?.itemId ?? null;
  const revealRequest = reveal?.request ?? null;

  useEffect(() => {
    const content = contentRef.current;
    if (revealedItemId === null || content === null) return;
    const holder = holderOf(content, revealedItemId);
    if (holder === null) return;
    holder.tabIndex = -1;
    holder.scrollIntoView({ block: 'center' });
    holder.focus({ preventScroll: true });
  }, [contentRef, revealedItemId, revealRequest]);
  return (
    <div className="relative min-h-40 flex-1">
      {activity?.latest?.kind === 'compacting' ? (
        <div className="absolute inset-x-0 top-0 z-10">
          <Banner tone="neutral" icon={<CompactedIcon />} className="rounded-none shadow-md">
            {messages.activity.compactingBanner}
          </Banner>
        </div>
      ) : null}
      <div
        ref={viewportRef}
        role="region"
        aria-label={messages.session.conversation}
        data-tour="conversation"
        tabIndex={0}
        onScroll={onScroll}
        className="relative h-full overflow-y-auto px-4 py-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <div ref={contentRef} className="flex flex-col gap-4">
          {nodes.length === 0 ? (
            <EmptyState icon={<ConversationIcon />} title={messages.session.emptyConversation} />
          ) : (
            <ToolSecondsContext value={toolSeconds}>
              <ConversationNodes nodes={nodes} transcript={transcript} />
            </ToolSecondsContext>
          )}
          {liveText ? (
            <section aria-label={messages.session.writing}>
              <Markdown text={liveText} />
            </section>
          ) : null}
          <StatusLine activity={activity} workingSince={workingSince} runningTool={runningTool} />
        </div>
      </div>
      {atTop ? null : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-linear-to-b from-canvas to-transparent"
        />
      )}
      {atBottom ? null : (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <Button size="sm" className="pointer-events-auto shadow-lg" onClick={jumpToEnd}>
            <JumpToEndIcon size="button" />
            {messages.session.jumpToEnd}
          </Button>
        </div>
      )}
    </div>
  );
}
