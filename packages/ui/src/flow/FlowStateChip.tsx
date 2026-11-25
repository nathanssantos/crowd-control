import type { FlowNodeState } from '@crowd-control/protocol';
import { StateChip } from '../components/StateChip.tsx';
import { FlowStateIcon } from './flowLooks.tsx';
import { FLOW_STATE_TONES, FLOW_STATES_DRAWN_AS_OUTLINE } from './flowTones.ts';
import type { FlowWords } from './flowWords.ts';

export interface FlowStateChipProps {
  state: FlowNodeState;
  words: Pick<FlowWords, 'states'>;
}

export function FlowStateChip({ state, words }: FlowStateChipProps) {
  return (
    <StateChip
      tone={FLOW_STATE_TONES[state]}
      icon={<FlowStateIcon state={state} />}
      label={words.states[state]}
      outlined={FLOW_STATES_DRAWN_AS_OUTLINE.has(state)}
    />
  );
}
