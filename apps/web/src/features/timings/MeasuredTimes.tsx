import type { Timing } from '@crowd-control/core';
import { formatRoughDuration } from '../../lib/format.ts';
import { messages } from '../../messages.ts';
import { useTimings } from './timingsContext.ts';

const words = messages.timings;

const KIND_ORDER: Timing['kind'][] = ['agent', 'command'];

function agentsFirst(a: Timing, b: Timing): number {
  return KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.label.localeCompare(b.label);
}

function rangeOf({ shortestMs, longestMs }: Timing): string[] {
  const shortest = formatRoughDuration(shortestMs);
  const longest = formatRoughDuration(longestMs);
  return shortest === longest ? [] : [words.range(shortest, longest)];
}

export function MeasuredTimes() {
  const timings = Object.values(useTimings()).sort(agentsFirst);
  if (timings.length === 0) return <p className="text-xs text-ink-muted">{words.unmeasured}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {timings.map((timing) => (
        <li key={timing.key} className="flex flex-col gap-0.5">
          <span className="font-mono text-xs font-medium break-all">{timing.label}</span>
          <span className="text-xs text-ink-muted tabular-nums">
            {[
              words.usual(formatRoughDuration(timing.typicalMs)),
              ...rangeOf(timing),
              words.runs(timing.runs),
            ].join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}
