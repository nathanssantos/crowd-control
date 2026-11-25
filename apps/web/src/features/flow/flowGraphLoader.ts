import { lazyValue } from '../../lib/lazyValue.ts';

export const flowGraph = lazyValue(() =>
  import('./renderFlowGraph.ts').then((module) => module.renderFlowGraph),
);
