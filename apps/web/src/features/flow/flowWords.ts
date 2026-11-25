import type { FlowWords } from '@crowd-control/ui';
import { messages } from '../../messages.ts';

export const FLOW_WORDS: FlowWords = {
  states: messages.flow.states,
  assumed: messages.flow.assumed,
  inside: messages.flow.inside,
  dependsOn: messages.flow.dependsOn,
  zoomIn: messages.flow.zoomIn,
  zoomOut: messages.flow.zoomOut,
  fitAll: messages.flow.fitAll,
  doneOf: messages.flow.doneOf,
  counted: messages.flow.counted,
};

export const SESSION_FLOW_WORDS: FlowWords = {
  ...FLOW_WORDS,
  states: { ...FLOW_WORDS.states, skipped: messages.flow.interrupted },
  counted: { ...FLOW_WORDS.counted, skipped: messages.flow.interruptedCount },
};
