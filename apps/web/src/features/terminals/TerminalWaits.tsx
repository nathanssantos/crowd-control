import { type WaitingTerminal, waitingTerminals } from '@crowd-control/core';
import { Badge, PulseDot, TerminalIcon, TextLink } from '@crowd-control/ui';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { TerminalQuestion } from './TerminalQuestion.tsx';
import { terminalPath, terminalTitle, waitKind } from './terminalWords.ts';

function TerminalWaitRow({
  terminal,
  onFollow,
}: {
  terminal: WaitingTerminal;
  onFollow?: () => void;
}) {
  const projectName = usePanelStore((state) => state.workspace.projects[terminal.projectId]?.name);
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-l-4 border-attention/45 border-l-attention bg-attention-soft p-3">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-label text-attention-ink uppercase">
          <TerminalIcon size="small" />
          {waitKind(terminal.waiting)}
        </span>
        <span className="text-xs text-ink-muted">
          {[projectName, terminalTitle(terminal)].filter(Boolean).join(' · ')}
        </span>
      </span>
      <TerminalQuestion wait={terminal.waiting} />
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge tone="attention">
          <PulseDot />
          {messages.terminals.answerThere}
        </Badge>
        <TextLink asChild className="text-dense max-shell:min-h-11">
          <Link
            to={terminalPath(terminal.id)}
            {...(onFollow === undefined ? {} : { onClick: onFollow })}
          >
            {messages.terminals.seeConversation}
          </Link>
        </TextLink>
      </span>
    </li>
  );
}

export function TerminalWaits({ onFollow }: { onFollow?: () => void }) {
  const terminals = usePanelStore((state) => state.workspace.terminals);
  const waiting = useMemo(() => waitingTerminals({ terminals }), [terminals]);
  if (waiting.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">
        {messages.terminals.group}
      </h3>
      <ul className="flex flex-col gap-2">
        {waiting.map((terminal) => (
          <TerminalWaitRow
            key={terminal.id}
            terminal={terminal}
            {...(onFollow === undefined ? {} : { onFollow })}
          />
        ))}
      </ul>
    </div>
  );
}
