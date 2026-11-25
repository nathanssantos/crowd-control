import type { TerminalSession } from '@crowd-control/protocol';
import { formatRelativeTime } from '../../lib/format.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';

export function TerminalActivity({ terminal }: { terminal: TerminalSession }) {
  const now = useNow();
  const when = now === null ? null : formatRelativeTime(terminal.lastActivityAt, now);
  return (
    <>
      {terminal.agents.length === 0 ? null : (
        <span>{messages.terminals.agents(terminal.agents.length)}</span>
      )}
      {when === null ? null : <span>{messages.terminals.lastActivity(when)}</span>}
    </>
  );
}
