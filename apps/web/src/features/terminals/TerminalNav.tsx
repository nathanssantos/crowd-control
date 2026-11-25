import { terminalsOf } from '@crowd-control/core';
import { cx, FOCUS_RING, TerminalIcon, TOUCH_TARGET } from '@crowd-control/ui';
import { useMemo } from 'react';
import { Link, NavLink } from 'react-router';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { TerminalStateChip } from './TerminalStateChip.tsx';
import { terminalPath, terminalTitle } from './terminalWords.ts';

const SHOWN_IN_THE_TREE = 3;

const ITEM_CLASSES = cx(
  'flex min-h-8 items-center gap-2 rounded-md py-1 pr-2.5 pl-5 text-dense text-ink-muted',
  'transition-colors duration-150 hover:bg-raised',
  TOUCH_TARGET,
  FOCUS_RING,
);

export interface TerminalNavProps {
  projectId: string;
  projectName: string;
  onNavigate: () => void;
}

export function TerminalNav({ projectId, projectName, onNavigate }: TerminalNavProps) {
  const terminals = usePanelStore((state) => state.workspace.terminals);
  const ofTheProject = useMemo(() => terminalsOf({ terminals }, projectId), [terminals, projectId]);
  if (ofTheProject.length === 0) return null;
  const hidden = ofTheProject.length - SHOWN_IN_THE_TREE;
  return (
    <ul aria-label={`${messages.terminals.group}: ${projectName}`} className="flex flex-col">
      {ofTheProject.slice(0, SHOWN_IN_THE_TREE).map((terminal) => (
        <li key={terminal.id}>
          <NavLink
            to={terminalPath(terminal.id)}
            onClick={onNavigate}
            className={({ isActive }) =>
              cx(ITEM_CLASSES, isActive && 'bg-accent-soft text-accent-ink hover:bg-accent-soft')
            }
          >
            <TerminalIcon size="small" />
            <span className="min-w-0 flex-1 truncate">{terminalTitle(terminal)}</span>
            <TerminalStateChip state={terminal.state} compact />
          </NavLink>
        </li>
      ))}
      {hidden > 0 ? (
        <li>
          <Link to="/" onClick={onNavigate} className={ITEM_CLASSES}>
            {messages.terminals.more(hidden)}
          </Link>
        </li>
      ) : null}
    </ul>
  );
}
