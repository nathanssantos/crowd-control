import type { FlowSummary } from '@crowd-control/core';
import type { FlowNode, FlowNodeState } from '@crowd-control/protocol';

export interface FlowWords {
  states: Record<FlowNodeState, string>;
  assumed: string;
  inside: (count: number) => string;
  dependsOn: string;
  zoomIn: string;
  zoomOut: string;
  fitAll: string;
  doneOf: (done: number, total: number) => string;
  counted: Partial<Record<FlowNodeState, (count: number) => string>>;
}

const SUMMARY_ORDER: FlowNodeState[] = [
  'running',
  'waiting',
  'ready',
  'queued',
  'blocked',
  'failed',
  'skipped',
];

export function flowNodeName(
  label: string,
  node: Pick<FlowNode, 'state'>,
  words: FlowWords,
): string {
  return `${label}, ${words.states[node.state].toLowerCase()}`;
}

export function flowSummaryParts(summary: FlowSummary, words: FlowWords): string[] {
  if (summary.total === 0) return [];
  const counted = SUMMARY_ORDER.flatMap((state) => {
    const sentence = words.counted[state];
    return summary[state] > 0 && sentence ? [sentence(summary[state])] : [];
  });
  return [words.doneOf(summary.done, summary.total), ...counted];
}
