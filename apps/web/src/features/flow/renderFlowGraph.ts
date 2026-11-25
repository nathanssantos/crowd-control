import { FlowGraph, type FlowGraphProps } from '@crowd-control/ui';
import { createElement, type ReactNode } from 'react';

export function renderFlowGraph(props: FlowGraphProps): ReactNode {
  return createElement(FlowGraph, props);
}
