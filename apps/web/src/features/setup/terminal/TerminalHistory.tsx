import type { TerminalOpening } from '@crowd-control/protocol';
import { Collapsible } from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FailureNotice } from '../../../components/FailureNotice.tsx';
import { formatRelativeTime } from '../../../lib/format.ts';
import { useNow } from '../../../lib/useNow.ts';
import { messages } from '../../../messages.ts';
import { useApiClient } from '../../../panelContext.ts';
import { TERMINAL_OPENINGS_KEY } from './useTerminalDesk.ts';

const words = messages.terminal;

function endOf({ end, exitCode }: TerminalOpening): string {
  if (end === null) return words.ends.running;
  return end === 'exited' ? words.ends.exited(exitCode ?? 0) : words.ends[end];
}

export function TerminalHistory() {
  const client = useApiClient();
  const [openedAt] = useState(() => Date.now());
  const now = useNow() ?? openedAt;
  const openings = useQuery({
    queryKey: TERMINAL_OPENINGS_KEY,
    queryFn: () => client.terminalOpenings(),
  });
  return (
    <Collapsible
      summary={<span className="text-dense font-medium">{words.history}</span>}
      triggerClassName="min-h-9 max-shell:min-h-11"
    >
      <div className="pt-1 pl-6">
        {openings.isError ? (
          <FailureNotice summary={words.historyFailed} error={openings.error} />
        ) : null}
        {openings.data?.length === 0 ? (
          <p className="text-dense text-ink-muted">{words.historyNone}</p>
        ) : null}
        {openings.data === undefined || openings.data.length === 0 ? null : (
          <ul aria-label={words.history} className="flex flex-col divide-y divide-line">
            {openings.data.map((opening) => (
              <li
                key={opening.terminalId}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2"
              >
                <code className="min-w-0 flex-1 basis-56 font-mono text-xs break-all">
                  {opening.command}
                </code>
                <span className="text-xs text-ink-muted tabular-nums">
                  {[formatRelativeTime(opening.openedAt, now), endOf(opening)]
                    .filter((part) => part !== null)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Collapsible>
  );
}
