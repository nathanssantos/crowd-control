import type { AgentStatus } from '@crowd-control/protocol';
import type { Tone } from '@crowd-control/ui';

export const AGENT_TONES: Record<AgentStatus, Tone> = {
  running: 'accent',
  completed: 'success',
  failed: 'danger',
  stopped: 'muted',
};
