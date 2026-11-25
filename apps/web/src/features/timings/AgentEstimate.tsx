import type { RequestEstimate } from '@crowd-control/core';
import { Tooltip } from '@crowd-control/ui';
import { formatClock } from '../../lib/format.ts';
import { useCurrentTime } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';

const words = messages.timings;

export function AgentEstimate({ estimate }: { estimate: RequestEstimate | null }) {
  const now = useCurrentTime();
  const clock = estimate === null ? null : formatClock(estimate.endsAt);
  if (estimate === null || clock === null) return null;
  const over = Date.parse(estimate.endsAt) < now;
  const line = (
    <span
      className={over ? 'text-xs text-ink tabular-nums' : 'text-xs text-ink-muted tabular-nums'}
    >
      {over ? words.agentOver(clock) : words.agent(clock)}
      {estimate.note === '' ? null : <span className="sr-only"> ({estimate.note})</span>}
    </span>
  );
  return estimate.note === '' ? line : <Tooltip content={estimate.note}>{line}</Tooltip>;
}
