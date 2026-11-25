import type { FlowNodeKind, FlowNodeState } from '@crowd-control/protocol';
import type { ReactNode } from 'react';
import { PulseDot } from '../components/PulseDot.tsx';
import {
  CheckStepIcon,
  DoneIcon,
  FailedIcon,
  type IconProps,
  PendingIcon,
  QueuedIcon,
  SkillIcon,
  StepsIcon,
  SubagentIcon,
  WaitingIcon,
} from '../icons.ts';
import { BlockedIcon, ReadyIcon, SkippedIcon, WorkItemIcon } from './flowIcons.ts';

const KIND_ICONS: Record<FlowNodeKind, (props: IconProps) => ReactNode> = {
  step: StepsIcon,
  item: WorkItemIcon,
  agent: SubagentIcon,
  skill: SkillIcon,
  check: CheckStepIcon,
  group: StepsIcon,
};

export function FlowKindIcon({ kind }: { kind: FlowNodeKind }) {
  const Icon = KIND_ICONS[kind];
  return <Icon className="text-ink-muted" />;
}

export function FlowStateIcon({ state }: { state: FlowNodeState }) {
  switch (state) {
    case 'running':
      return <PulseDot />;
    case 'waiting':
      return <WaitingIcon size="small" active />;
    case 'done':
      return <DoneIcon size="small" />;
    case 'failed':
      return <FailedIcon size="small" />;
    case 'blocked':
      return <BlockedIcon size="small" />;
    case 'ready':
      return <ReadyIcon size="small" />;
    case 'queued':
      return <QueuedIcon size="small" />;
    case 'skipped':
      return <SkippedIcon size="small" />;
    case 'pending':
      return <PendingIcon size="small" />;
  }
}
