import { layoutFlow } from '@crowd-control/core';
import type { Flow, FlowNode } from '@crowd-control/protocol';
import {
  type FlowGraphProps,
  FlowList,
  type FlowNodeToReveal,
  type FlowWords,
  SkeletonRows,
} from '@crowd-control/ui';
import { type ReactNode, useMemo } from 'react';
import { messages } from '../../messages.ts';
import { flowGraph } from './flowGraphLoader.ts';
import { FLOW_WORDS } from './flowWords.ts';
import type { FlowPresentation } from './presentation.ts';

function FlowGraphHost(props: FlowGraphProps) {
  const render = flowGraph.useValue();
  return render === null ? (
    <SkeletonRows label={messages.flow.loadingGraph} rows={4} className="p-4" />
  ) : (
    render(props)
  );
}

export interface FlowViewProps {
  flow: Flow;
  presentation: FlowPresentation;
  graphLabel: string;
  listLabel: string;
  selectedId?: string | null;
  onSelect?: (node: FlowNode) => void;
  nodeLabel?: (node: FlowNode) => string;
  laneLabel?: (lane: string | null) => string | null;
  identityOf?: (node: FlowNode) => ReactNode;
  noteOf?: (node: FlowNode) => ReactNode;
  graphToolbar?: ReactNode;
  reveal?: FlowNodeToReveal | null;
  words?: FlowWords;
}

export function FlowView({
  flow,
  presentation,
  graphLabel,
  listLabel,
  selectedId = null,
  onSelect,
  nodeLabel,
  laneLabel,
  identityOf,
  noteOf,
  graphToolbar,
  reveal,
  words = FLOW_WORDS,
}: FlowViewProps) {
  const layout = useMemo(() => layoutFlow(flow), [flow]);
  const shared = {
    flow,
    layout,
    words,
    selectedId,
    ...(onSelect === undefined ? {} : { onSelect }),
    ...(nodeLabel === undefined ? {} : { nodeLabel }),
    ...(laneLabel === undefined ? {} : { laneLabel }),
    ...(identityOf === undefined ? {} : { identityOf }),
    ...(noteOf === undefined ? {} : { noteOf }),
    ...(reveal === undefined ? {} : { reveal }),
  };
  const toolbar = graphToolbar === undefined ? {} : { toolbar: graphToolbar };
  return presentation === 'list' ? (
    <FlowList {...shared} label={listLabel} />
  ) : (
    <FlowGraphHost {...shared} label={graphLabel} {...toolbar} />
  );
}
