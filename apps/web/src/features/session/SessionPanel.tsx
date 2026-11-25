import {
  agentLabel,
  type AgentNode,
  agentsRunningFirst,
  type AgentTask,
  agentTimingKey,
  backgroundTimingKey,
  type BackgroundWork,
  readyTaskIds,
  type TranscriptState,
} from '@crowd-control/core';
import {
  Badge,
  cx,
  DeliverableIcon,
  DetailsIcon,
  DoneIcon,
  EmptyState,
  PendingIcon,
  PulseDot,
  StepsIcon,
  SubagentIcon,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  type Tone,
  Tooltip,
} from '@crowd-control/ui';
import { type ReactNode, useEffect, useRef } from 'react';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { AgentStatusChip } from '../../components/stateChips.tsx';
import { signalGuide } from '../../guides/signals.ts';
import {
  type EngineOfAnAgent,
  identityOfAgent,
  identityOfSession,
  takesNoEffortLevel,
} from '../../lib/agentIdentity.ts';
import { formatClock, formatCount, formatDuration, formatTokens } from '../../lib/format.ts';
import { useGuidedMode } from '../../lib/useGuidedMode.ts';
import { useKnownModels } from '../../lib/useKnownModels.ts';
import { messages } from '../../messages.ts';
import { instructionPath } from './instructionPath.ts';
import { usePanelStore } from '../../panelContext.ts';
import { useSessionAccountName } from '../accounts/useSessionAccountName.ts';
import { AgentHandback } from './AgentHandback.tsx';
import { DeliverableFileName, DeliverableKindIcon, DeliverableLink } from './DeliverablePieces.tsx';
import { ElapsedSince } from '../pendings/ElapsedSince.tsx';
import { MeasuredTimes } from '../timings/MeasuredTimes.tsx';
import { RunForecast } from '../timings/RunForecast.tsx';

export type SessionPanelTab = 'steps' | 'agents' | 'deliverables' | 'details';

export interface AgentToReveal {
  agentId: string;
  request: string;
}

const STEP_STATUS_LABELS: Record<AgentTask['status'], string> = {
  pending: messages.steps.pending,
  in_progress: messages.steps.inProgress,
  completed: messages.steps.completed,
};

const SECTION_LABEL_CLASSES = 'text-xs font-medium text-ink-muted';

function StepMarker({ status }: { status: AgentTask['status'] }) {
  if (status === 'in_progress') return <PulseDot className="text-accent-ink" />;
  if (status === 'completed') {
    return <DoneIcon className="text-success-ink" />;
  }
  return <PendingIcon className="text-line-strong" />;
}

function StepsTab({ tasks }: { tasks: AgentTask[] }) {
  if (tasks.length === 0) {
    return (
      <EmptyState
        icon={<StepsIcon />}
        title={messages.steps.emptyTitle}
        description={messages.steps.emptyDescription}
      />
    );
  }
  const ready = readyTaskIds(tasks);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const openBlockersOf = (task: AgentTask) =>
    task.blockedBy.flatMap((blockerId) => {
      const blocker = taskById.get(blockerId);
      return blocker && blocker.status !== 'completed' ? [blocker] : [];
    });
  return (
    <ol className="flex flex-col">
      {tasks.map((task, index) => (
        <li key={task.id} className="relative flex items-start gap-3 pb-4 last:pb-0">
          {index === tasks.length - 1 ? null : (
            <span
              aria-hidden="true"
              className="absolute top-5 bottom-0 left-2 w-px -translate-x-1/2 bg-line"
            />
          )}
          <span className="relative mt-0.5 inline-flex size-4 shrink-0 items-center justify-center">
            <StepMarker status={task.status} />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p
              className={cx(
                'text-dense wrap-break-word',
                task.status === 'in_progress' && 'font-medium text-accent-ink',
                task.status === 'completed' && 'text-ink-muted',
              )}
            >
              {task.subject}
            </p>
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
              {STEP_STATUS_LABELS[task.status]}
              {ready.includes(task.id) ? <Badge tone="accent">{messages.steps.ready}</Badge> : null}
            </p>
            {task.status === 'pending'
              ? openBlockersOf(task).map((blocker) => (
                  <p key={blocker.id} className="text-xs wrap-break-word text-ink-muted">
                    {messages.steps.waitsFor(blocker.subject)}
                  </p>
                ))
              : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function AgentFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-1">
      <dt>{label}:</dt>
      <dd className="min-w-0 wrap-break-word text-ink">{children}</dd>
    </div>
  );
}

interface AgentBranchProps {
  agent: AgentNode;
  agents: AgentNode[];
  reveal: AgentToReveal | null;
}

function AgentBranch({ agent, agents, reveal }: AgentBranchProps) {
  const guided = useGuidedMode();
  const profiles = usePanelStore((state) => state.workspace.settings.profiles);
  const children = agents.filter((other) => other.parentAgentId === agent.id);
  const row = useRef<HTMLDivElement>(null);
  const revealRequest = reveal?.agentId === agent.id ? reveal.request : null;
  const label = agentLabel(agent) ?? agent.description;

  useEffect(() => {
    if (revealRequest === null) return;
    row.current?.scrollIntoView({ block: 'nearest' });
    row.current?.focus({ preventScroll: true });
  }, [revealRequest]);

  return (
    <li className="flex flex-col">
      <div
        ref={row}
        tabIndex={-1}
        className="flex flex-col gap-1.5 rounded-md py-3 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
      >
        <div className="flex items-start gap-2">
          <SubagentIcon className="mt-0.5 text-ink-muted" />
          <p className="min-w-0 flex-1 text-dense font-medium wrap-break-word">
            {agent.description}
          </p>
          <AgentStatusChip status={agent.status} />
        </div>
        {guided ? null : (
          <AgentIdentityLine identity={identityOfAgent(agent, profiles)} className="pl-6" />
        )}
        {guided ? null : (
          <dl className="flex flex-wrap gap-x-3 gap-y-0.5 pl-6 text-xs text-ink-muted tabular-nums">
            <AgentFact label={messages.agents.tokens}>{formatTokens(agent.totalTokens)}</AgentFact>
            <AgentFact label={messages.agents.toolUses}>{formatCount(agent.toolUses)}</AgentFact>
            <AgentFact label={messages.agents.duration}>
              {formatDuration(agent.durationMs)}
            </AgentFact>
            {agent.lastToolName === null ? null : (
              <AgentFact label={messages.agents.lastTool}>{agent.lastToolName}</AgentFact>
            )}
            {agent.agentType === null || agent.agentType === label ? null : (
              <AgentFact label={messages.agents.agentType}>{agent.agentType}</AgentFact>
            )}
          </dl>
        )}
        {agent.status === 'running' ? (
          <RunForecast
            timingKey={agentTimingKey(agent.agentType)}
            startedAt={agent.startedAt}
            saysWhenUnmeasured
            className="pl-6"
          />
        ) : null}
        {agent.background ? (
          <p className="pl-6 text-xs text-ink-muted">{messages.agents.background}</p>
        ) : null}
        <AgentHandback agent={agent} label={label} />
      </div>
      {children.length > 0 ? (
        <ul className="ml-2 flex flex-col divide-y divide-line border-l border-line pl-3">
          {children.map((child) => (
            <AgentBranch key={child.id} agent={child} agents={agents} reveal={reveal} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

interface AgentsTabProps {
  transcript: TranscriptState;
  reveal: AgentToReveal | null;
}

const BACKGROUND_TONES: Record<BackgroundWork['status'], Tone> = {
  running: 'accent',
  completed: 'success',
  failed: 'danger',
  stopped: 'muted',
};

function BackgroundRow({ work, timingKey }: { work: BackgroundWork; timingKey: string | null }) {
  return (
    <li className="flex flex-col gap-1 py-3">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 flex-1 text-sm font-medium wrap-break-word">
          {work.description}
        </span>
        <Badge tone={BACKGROUND_TONES[work.status]}>
          {messages.pendings.backgroundStates[work.status]}
        </Badge>
      </span>
      {work.status === 'running' ? (
        <span className="flex flex-wrap gap-x-2 text-xs text-ink-muted">
          <ElapsedSince startedAt={Date.parse(work.startedAt)} />
          <RunForecast timingKey={timingKey} startedAt={work.startedAt} saysWhenUnmeasured />
        </span>
      ) : work.summary === '' ? null : (
        <span className="text-dense wrap-break-word whitespace-pre-wrap text-ink-muted">
          {work.summary}
        </span>
      )}
    </li>
  );
}

function AgentsTab({ transcript, reveal }: AgentsTabProps) {
  const agents = agentsRunningFirst(transcript);
  const background = Object.values(transcript.background).sort((a, b) =>
    a.startedAt.localeCompare(b.startedAt),
  );
  if (agents.length === 0 && background.length === 0) {
    return (
      <EmptyState
        icon={<SubagentIcon />}
        title={messages.agents.emptyTitle}
        description={messages.agents.emptyDescription}
      />
    );
  }
  const known = new Set(agents.map((agent) => agent.id));
  const roots = agents.filter(
    (agent) => agent.parentAgentId === null || !known.has(agent.parentAgentId),
  );
  return (
    <div className="flex flex-col gap-4">
      {roots.length === 0 ? null : (
        <ul className="-my-3 flex flex-col divide-y divide-line">
          {roots.map((agent) => (
            <AgentBranch key={agent.id} agent={agent} agents={agents} reveal={reveal} />
          ))}
        </ul>
      )}
      {background.length === 0 ? null : (
        <section aria-label={messages.pendings.backgroundGroup} className="flex flex-col">
          <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">
            {messages.pendings.backgroundGroup}
          </h3>
          <ul className="flex flex-col divide-y divide-line">
            {background.map((work) => (
              <BackgroundRow
                key={work.id}
                work={work}
                timingKey={backgroundTimingKey(transcript, work.toolUseId)}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function DeliverablesTab({ transcript }: { transcript: TranscriptState }) {
  if (transcript.deliverables.length === 0) {
    return (
      <EmptyState
        icon={<DeliverableIcon />}
        title={messages.deliverables.emptyTitle}
        description={messages.deliverables.emptyDescription}
      />
    );
  }
  return (
    <ul className="-my-3 flex flex-col divide-y divide-line">
      {transcript.deliverables.map((deliverable) => {
        const updatedAt =
          deliverable.updatedAt === null ? null : formatClock(deliverable.updatedAt);
        return (
          <li key={deliverable.id} className="flex flex-col gap-1 py-3">
            <p className={cx('flex flex-wrap items-center gap-x-1.5', SECTION_LABEL_CLASSES)}>
              <DeliverableKindIcon kind={deliverable.kind} />
              {messages.deliverables.kinds[deliverable.kind]}
              {updatedAt === null ? null : (
                <span className="font-normal tabular-nums">
                  · {messages.deliverables.updatedAt(updatedAt)}
                </span>
              )}
            </p>
            {deliverable.title === '' ? null : (
              <p className="text-dense font-medium wrap-break-word">{deliverable.title}</p>
            )}
            <DeliverableFileName deliverable={deliverable} />
            {deliverable.note === '' ? null : (
              <p className="text-xs wrap-break-word whitespace-pre-wrap text-ink-muted">
                {deliverable.note}
              </p>
            )}
            <DeliverableLink deliverable={deliverable} />
          </li>
        );
      })}
    </ul>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-2.5">
      <dt className={SECTION_LABEL_CLASSES}>{label}</dt>
      <dd className="text-dense wrap-break-word">{children}</dd>
    </div>
  );
}

function NameList({ names }: { names: string[] }) {
  if (names.length === 0) return <span className="text-ink-muted">{messages.details.none}</span>;
  return (
    <ul className="flex flex-wrap gap-1">
      {names.map((name) => (
        <li key={name}>
          <Badge className="font-mono">{name}</Badge>
        </li>
      ))}
    </ul>
  );
}

function DetailsTab({ transcript }: { transcript: TranscriptState }) {
  const accountName = useSessionAccountName(
    usePanelStore((state) => state.workspace.sessions[transcript.sessionId]?.accountId ?? null),
  );
  const session = usePanelStore((state) => state.workspace.sessions[transcript.sessionId]);
  const modelsOfTheWorkspace = useKnownModels(transcript.sessionId);
  const models = transcript.models.length > 0 ? transcript.models : modelsOfTheWorkspace;
  const { details } = transcript;
  if (details === null) {
    return (
      <EmptyState
        icon={<DetailsIcon />}
        title={messages.details.emptyTitle}
        description={messages.details.emptyDescription}
      />
    );
  }
  const reported = { ...transcript.main, effortAssumed: false };
  const lead = session === undefined ? reported : identityOfSession(session, transcript.main);
  const engine: EngineOfAnAgent = { ...lead, model: lead.model ?? details.model };
  const withoutEffortLevel = takesNoEffortLevel(engine, models);
  return (
    <dl className="-my-2.5 flex flex-col divide-y divide-line">
      <DetailRow label={messages.details.claudeCodeVersion}>
        <span className="font-mono tabular-nums">{details.claudeCodeVersion}</span>
      </DetailRow>
      {accountName === null ? null : (
        <DetailRow label={messages.accounts.detailsRow}>{accountName}</DetailRow>
      )}
      <DetailRow label={messages.details.authentication}>
        {messages.details.authenticationLabels[details.authentication] ?? details.authentication}
      </DetailRow>
      <DetailRow label={messages.details.model}>
        <span className="font-mono">{engine.model}</span>
      </DetailRow>
      {withoutEffortLevel ? (
        <DetailRow label={messages.details.effort}>{messages.details.noEffortLevel}</DetailRow>
      ) : engine.effort === null ? null : (
        <DetailRow label={messages.details.effort}>
          {engine.effort}
          {engine.effortAssumed ? (
            <span className="text-ink-muted"> ({messages.agent.assumed})</span>
          ) : null}
        </DetailRow>
      )}
      <DetailRow label={messages.timings.title}>
        <MeasuredTimes />
      </DetailRow>
      <DetailRow label={messages.details.cwd}>
        <span className="font-mono text-xs break-all">{details.cwd}</span>
      </DetailRow>
      <DetailRow label={messages.details.skills}>
        <NameList names={details.skills} />
      </DetailRow>
      <DetailRow label={messages.details.slashCommands}>
        <NameList names={details.slashCommands} />
      </DetailRow>
      <DetailRow label={messages.details.agents}>
        <NameList names={details.agents} />
      </DetailRow>
      <DetailRow label={messages.details.mcpServers}>
        {details.mcpServers.length === 0 ? (
          <span className="text-ink-muted">{messages.details.none}</span>
        ) : (
          <ul className="flex flex-col gap-1">
            {details.mcpServers.map((server) => (
              <li key={server.name} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{server.name}</span>
                <Badge>{server.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </DetailRow>
      <DetailRow label={messages.details.instructions}>
        <p className="pb-2 text-xs text-pretty text-ink-muted">
          {messages.details.instructionsHelp}
        </p>
        {transcript.instructions.length === 0 ? (
          <p className="text-xs text-ink-muted">{messages.details.instructionsEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {transcript.instructions.map((instruction) => (
              <li key={instruction.path} className="flex flex-wrap items-baseline gap-x-2">
                <Tooltip content={instruction.path}>
                  <span className="font-mono text-xs break-all">
                    {instructionPath(instruction.path, details.cwd)}
                    <span className="sr-only">, {instruction.path}</span>
                  </span>
                </Tooltip>
                <span className="text-xs text-ink-muted">
                  {messages.details.instructionScopes[instruction.scope]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DetailRow>
      {transcript.agentTypes.length === 0 ? null : (
        <DetailRow label={messages.details.agentTypes}>
          <p className="pb-2 text-xs text-pretty text-ink-muted">
            {messages.details.agentTypesHelp}
          </p>
          <ul className="flex flex-col gap-2">
            {transcript.agentTypes.map((agentType) => (
              <li key={agentType.name} className="flex flex-col gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-mono text-xs font-medium">{agentType.name}</span>
                  <span className="font-mono text-xs text-ink-muted">
                    {agentType.model ?? messages.details.agentTypeInherits}
                  </span>
                </span>
                {agentType.description === '' ? null : (
                  <span className="text-xs text-pretty text-ink-muted">
                    {agentType.description}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </DetailRow>
      )}
    </dl>
  );
}

function isPanelTab(value: string): value is SessionPanelTab {
  return value === 'steps' || value === 'agents' || value === 'deliverables' || value === 'details';
}

export interface SessionPanelProps {
  transcript: TranscriptState;
  tab: SessionPanelTab;
  onTabChange: (tab: SessionPanelTab) => void;
  revealAgent?: AgentToReveal | null;
}

export function SessionPanel({
  transcript,
  tab,
  onTabChange,
  revealAgent = null,
}: SessionPanelProps) {
  const guided = useGuidedMode();
  const shownTab = guided && tab === 'details' ? 'steps' : tab;
  return (
    <Tabs
      value={shownTab}
      onValueChange={(value) => {
        if (!isPanelTab(value)) return;
        onTabChange(value);
        signalGuide(`tab-changed:${value}`);
      }}
      className="h-full"
    >
      <TabList label={messages.panel.tabs}>
        <Tab value="steps" tourTarget="tab-steps">
          {messages.panel.steps}
        </Tab>
        <Tab value="agents" tourTarget="tab-agents">
          {messages.panel.agents}
        </Tab>
        <Tab value="deliverables" tourTarget="tab-deliverables">
          {messages.panel.deliverables}
        </Tab>
        {guided ? null : <Tab value="details">{messages.panel.details}</Tab>}
      </TabList>
      <TabPanel value="steps">
        <StepsTab tasks={transcript.tasks} />
      </TabPanel>
      <TabPanel value="agents">
        <AgentsTab transcript={transcript} reveal={revealAgent} />
      </TabPanel>
      <TabPanel value="deliverables">
        <DeliverablesTab transcript={transcript} />
      </TabPanel>
      {guided ? null : (
        <TabPanel value="details">
          <DetailsTab transcript={transcript} />
        </TabPanel>
      )}
    </Tabs>
  );
}
