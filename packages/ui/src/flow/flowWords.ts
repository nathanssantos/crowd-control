import type { FlowNode, FlowNodeState } from '@crowd-control/protocol';

export interface FlowWords {
  states: Record<FlowNodeState, string>;
  assumed: string;
  inside: (count: number) => string;
  dependsOn: string;
  zoomIn: string;
  zoomOut: string;
  fitAll: string;
}

export function flowNodeName(
  label: string,
  { node, words }: { node: Pick<FlowNode, 'state'>; words: FlowWords },
): string {
  return `${label}, ${words.states[node.state].toLowerCase()}`;
}
