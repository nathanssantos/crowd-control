import type { TerminalState } from '@crowd-control/protocol';
import {
  FailedIcon,
  IdleIcon,
  OfflineIcon,
  PulseDot,
  StateChip,
  type Tone,
  WaitingIcon,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../../messages.ts';

const LOOKS: Record<TerminalState, { tone: Tone; icon: ReactNode }> = {
  working: { tone: 'accent', icon: <PulseDot /> },
  waiting: { tone: 'attention', icon: <WaitingIcon size="small" active /> },
  idle: { tone: 'neutral', icon: <IdleIcon size="small" /> },
  failed: { tone: 'danger', icon: <FailedIcon size="small" /> },
  unknown: { tone: 'muted', icon: <OfflineIcon size="small" /> },
};

export interface TerminalStateChipProps {
  state: TerminalState;
  compact?: boolean;
}

export function TerminalStateChip({ state, compact = false }: TerminalStateChipProps) {
  const look = LOOKS[state];
  return (
    <StateChip
      tone={look.tone}
      icon={look.icon}
      label={messages.terminals.states[state]}
      compact={compact}
    />
  );
}
