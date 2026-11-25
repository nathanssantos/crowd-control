import {
  agentTimingKey,
  backgroundTimingKey,
  flowSummary,
  SESSION_LANES,
  sessionFlow,
  type TranscriptState,
} from '@crowd-control/core';
import type { FlowNode } from '@crowd-control/protocol';
import { EmptyState, FlowIcon, FlowSummaryLine } from '@crowd-control/ui';
import { useMemo } from 'react';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { identityInOneLine, identityOfAgent } from '../../lib/agentIdentity.ts';
import { useKnownModels } from '../../lib/useKnownModels.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { SESSION_FLOW_WORDS } from '../flow/flowWords.ts';
import { FlowView } from '../flow/FlowView.tsx';
import { PresentationChoice } from '../flow/PresentationChoice.tsx';
import { useFlowPresentation } from '../flow/useFlowPresentation.ts';
import { RunForecast } from '../timings/RunForecast.tsx';

const LANE_NAMES: Partial<Record<string, string>> = {
  [SESSION_LANES.skills]: messages.flow.sessionLanes.skills,
  [SESSION_LANES.steps]: messages.flow.sessionLanes.steps,
  [SESSION_LANES.agents]: messages.flow.sessionLanes.agents,
  [SESSION_LANES.background]: messages.pendings.backgroundGroup,
};

function laneName(lane: string | null): string | null {
  return lane === null ? null : (LANE_NAMES[lane] ?? lane);
}

export interface SessionFlowProps {
  transcript: TranscriptState;
  onShowAgent: (agentId: string) => void;
  onShowInConversation: (itemId: string) => void;
  onShowSteps: () => void;
}

export function SessionFlow({
  transcript,
  onShowAgent,
  onShowInConversation,
  onShowSteps,
}: SessionFlowProps) {
  const attention = usePanelStore((state) => state.workspace.attention);
  const profiles = usePanelStore((state) => state.workspace.settings.profiles);
  const models = useKnownModels(transcript.sessionId);
  const flow = useMemo(
    () => sessionFlow(transcript, Object.values(attention)),
    [transcript, attention],
  );
  const view = useFlowPresentation();

  if (flow.nodes.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
        <EmptyState icon={<FlowIcon />} title={messages.session.flowEmpty} />
      </div>
    );
  }

  const select = (node: FlowNode) => {
    const { agentId, toolUseId, messageId, taskId } = node.refs;
    if (node.kind === 'agent' && agentId !== undefined) {
      onShowAgent(agentId);
      return;
    }
    const itemId = toolUseId ?? messageId;
    if (itemId !== undefined) onShowInConversation(itemId);
    else if (taskId !== undefined) onShowSteps();
  };

  const identityOf = (node: FlowNode) => {
    const agent =
      node.refs.agentId === undefined ? undefined : transcript.agents[node.refs.agentId];
    if (!agent) return null;
    const identity = identityOfAgent(agent, profiles);
    return view.presentation === 'list' ? (
      <AgentIdentityLine identity={identity} />
    ) : (
      identityInOneLine(identity, {
        nameAlreadyShown: node.label,
        agentType: agent.agentType,
        models,
      })
    );
  };

  const forecastOfNode = (node: FlowNode) => {
    if (node.startedAt === null || node.endedAt !== null) return null;
    const agent =
      node.refs.agentId === undefined ? undefined : transcript.agents[node.refs.agentId];
    if (agent) {
      return <RunForecast timingKey={agentTimingKey(agent.agentType)} startedAt={node.startedAt} />;
    }
    if (node.lane !== SESSION_LANES.background) return null;
    return (
      <RunForecast
        timingKey={backgroundTimingKey(transcript, node.refs.toolUseId ?? null)}
        startedAt={node.startedAt}
      />
    );
  };

  const bar = (
    <div className="flex min-w-0 grow flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <FlowSummaryLine
        summary={flowSummary(flow)}
        words={SESSION_FLOW_WORDS}
        className="min-w-0 text-dense text-ink-muted"
      />
      {view.canChoose ? (
        <PresentationChoice value={view.presentation} onChange={view.choose} />
      ) : null}
    </div>
  );
  const shared = {
    flow,
    presentation: view.presentation,
    graphLabel: messages.session.flowGraphLabel,
    listLabel: messages.session.flowListLabel,
    onSelect: select,
    laneLabel: laneName,
    identityOf,
    noteOf: forecastOfNode,
    words: SESSION_FLOW_WORDS,
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-3">
      {view.presentation === 'graph' ? (
        <div
          data-tour="session-flow"
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line"
        >
          <FlowView {...shared} graphToolbar={bar} />
        </div>
      ) : (
        <>
          <div className="flex shrink-0">{bar}</div>
          <div data-tour="session-flow" className="relative min-h-0 flex-1 overflow-y-auto">
            <FlowView {...shared} />
          </div>
        </>
      )}
    </div>
  );
}
