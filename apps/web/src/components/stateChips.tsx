import type { AgentStatus, RequestState, SessionState } from '@crowd-control/protocol';
import {
  CancelledIcon,
  DoneIcon,
  FailedIcon,
  IdleIcon,
  StoppedIcon,
  PulseDot,
  QueuedIcon,
  StateChip,
  type Tone,
  WaitingIcon,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../messages.ts';

interface ChipLook {
  tone: Tone;
  icon: ReactNode;
}

const WORKING: ChipLook = { tone: 'accent', icon: <PulseDot /> };
const WAITING: ChipLook = { tone: 'attention', icon: <WaitingIcon size="small" active /> };
const DONE: ChipLook = { tone: 'success', icon: <DoneIcon size="small" /> };
const FAILED: ChipLook = { tone: 'danger', icon: <FailedIcon size="small" /> };
const STOPPED: ChipLook = { tone: 'muted', icon: <StoppedIcon size="small" /> };
const IDLE: ChipLook = { tone: 'neutral', icon: <IdleIcon size="small" /> };

const SESSION_LOOKS: Record<SessionState, ChipLook> = {
  working: WORKING,
  waiting: WAITING,
  idle: IDLE,
  failed: FAILED,
  stopped: STOPPED,
};

const REQUEST_LOOKS: Record<RequestState, ChipLook> = {
  queued: { tone: 'neutral', icon: <QueuedIcon size="small" /> },
  running: WORKING,
  waiting: WAITING,
  done: DONE,
  failed: FAILED,
  cancelled: { tone: 'muted', icon: <CancelledIcon size="small" /> },
};

const AGENT_LOOKS: Record<AgentStatus, ChipLook> = {
  running: WORKING,
  completed: DONE,
  failed: FAILED,
  stopped: STOPPED,
};

function lookOf(looks: Partial<Record<string, ChipLook>>, state: string): ChipLook {
  return looks[state] ?? IDLE;
}

function labelOf(labels: Partial<Record<string, string>>, state: string): string {
  return labels[state] ?? state;
}

export interface SessionStateChipProps {
  state: SessionState;
  compact?: boolean;
  plain?: boolean;
}

export function SessionStateChip({ state, compact = false, plain = false }: SessionStateChipProps) {
  const look = lookOf(SESSION_LOOKS, state);
  return (
    <StateChip
      tone={look.tone}
      icon={look.icon}
      label={labelOf(messages.sessionStates, state)}
      compact={compact}
      plain={plain}
    />
  );
}

export function RequestStateChip({ state }: { state: RequestState }) {
  const look = lookOf(REQUEST_LOOKS, state);
  return (
    <StateChip tone={look.tone} icon={look.icon} label={labelOf(messages.requestStates, state)} />
  );
}

export function AgentStatusChip({ status }: { status: AgentStatus }) {
  const look = lookOf(AGENT_LOOKS, status);
  return (
    <StateChip tone={look.tone} icon={look.icon} label={labelOf(messages.agentStatuses, status)} />
  );
}
