import type { FlowNodeState } from '@crowd-control/protocol';
import type { Tone } from '../tone.ts';

export const FLOW_STATE_TONES: Record<FlowNodeState, Tone> = {
  pending: 'neutral',
  ready: 'accent',
  running: 'accent',
  waiting: 'attention',
  queued: 'neutral',
  done: 'success',
  failed: 'danger',
  blocked: 'danger',
  skipped: 'muted',
};

export const FLOW_NODE_OUTLINES: Record<FlowNodeState, string> = {
  pending: 'border-line-strong bg-surface',
  ready: 'border-accent bg-surface',
  running: 'border-accent bg-accent-soft',
  waiting: 'border-attention bg-attention-soft',
  queued: 'border-line-strong bg-surface',
  done: 'border-success/60 bg-surface',
  failed: 'border-danger bg-danger-soft',
  blocked: 'border-danger bg-surface',
  skipped: 'border-line bg-surface text-ink-muted',
};

export const FLOW_STATES_DRAWN_AS_OUTLINE: ReadonlySet<FlowNodeState> = new Set([
  'ready',
  'blocked',
]);
