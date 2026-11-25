import { formatDuration } from '../../lib/format.ts';
import { useNow } from '../../lib/useNow.ts';

const SHORTEST_ELAPSED_MS = 1000;

export function ElapsedSince({ startedAt }: { startedAt: number }) {
  const now = useNow() ?? startedAt;
  return (
    <span aria-hidden="true" className="tabular-nums">
      {formatDuration(Math.max(SHORTEST_ELAPSED_MS, now - startedAt))}
    </span>
  );
}
