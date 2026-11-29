import { loopStatus, type LoopStatusSource } from '@crowd-control/core';
import {
  DoneIcon,
  IdleIcon,
  PendingIcon,
  PulseDot,
  StateChip,
  StoppedIcon,
  Tooltip,
  WaitingIcon,
} from '@crowd-control/ui';
import { formatRelativeTime } from '../../lib/format.ts';
import { messages } from '../../messages.ts';

const words = messages.loops.status;

export interface LoopStatusChipProps {
  loop: LoopStatusSource;
  now: number;
}

function StalledChip({ since }: { since: string | null }) {
  const chip = (
    <StateChip
      tone="neutral"
      icon={<StoppedIcon size="small" />}
      label={since === null ? words.stalledUnknown : words.stalled(since)}
    />
  );
  if (since === null) return chip;
  return (
    <Tooltip content={words.stalledHint(since)}>
      <span className="inline-flex">{chip}</span>
    </Tooltip>
  );
}

export function LoopStatusChip({ loop, now }: LoopStatusChipProps) {
  const status = loopStatus(loop, new Date(now));
  const since = status.since === null ? null : formatRelativeTime(status.since, now);
  switch (status.kind) {
    case 'running':
      return <StateChip tone="accent" icon={<PulseDot />} label={words.running} />;
    case 'waiting':
      return (
        <StateChip
          tone="attention"
          icon={<WaitingIcon size="small" active />}
          label={words.waiting}
        />
      );
    case 'stalled':
      return <StalledChip since={since} />;
    case 'paused':
      return (
        <StateChip
          tone="neutral"
          icon={<StoppedIcon size="small" />}
          label={since === null ? words.pausedUnknown : words.paused(since)}
        />
      );
    case 'done':
      return <StateChip tone="success" icon={<DoneIcon size="small" />} label={words.done} />;
    case 'planned':
      return <StateChip tone="neutral" icon={<PendingIcon size="small" />} label={words.planned} />;
    case 'none':
      return <StateChip tone="neutral" icon={<IdleIcon size="small" />} label={words.none} />;
    case 'other':
      return (
        <StateChip
          tone="neutral"
          icon={<IdleIcon size="small" />}
          label={status.text ?? words.none}
        />
      );
  }
}
