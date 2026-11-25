import type { TerminalSession } from '@crowd-control/protocol';
import { Badge, cx, FOCUS_RING, TerminalIcon } from '@crowd-control/ui';
import { Link } from 'react-router';
import { messages } from '../../messages.ts';
import { TerminalActivity } from './TerminalActivity.tsx';
import { TerminalStateChip } from './TerminalStateChip.tsx';
import { terminalPath, terminalTitle } from './terminalWords.ts';

export function TerminalRow({ terminal }: { terminal: TerminalSession }) {
  return (
    <li>
      <Link
        to={terminalPath(terminal.id)}
        className={cx(
          'flex flex-col gap-1 px-4 py-3 transition-colors duration-150 hover:bg-raised',
          FOCUS_RING,
          'focus-visible:-outline-offset-2',
        )}
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <TerminalIcon className="text-ink-muted" />
          <span className="min-w-0 truncate text-sm font-medium">{terminalTitle(terminal)}</span>
          <Badge>{messages.terminals.badge}</Badge>
          <Badge>{messages.terminals.readOnly}</Badge>
          <span className="ml-auto">
            <TerminalStateChip state={terminal.state} />
          </span>
        </span>
        <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
          <TerminalActivity terminal={terminal} />
        </span>
      </Link>
    </li>
  );
}
