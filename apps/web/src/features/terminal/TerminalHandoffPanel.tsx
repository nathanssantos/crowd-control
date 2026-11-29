import type { OpenedTerminal } from '@crowd-control/protocol';
import { Button, SkeletonRows } from '@crowd-control/ui';
import { useEffect, useId, useRef } from 'react';
import { CommandToCopy } from '../../components/CommandToCopy.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import type { TerminalHandoff } from './useTerminalHandoff.ts';

const words = messages.terminal;

export interface TerminalHandoffPanelProps {
  handoff: TerminalHandoff;
  checking: boolean;
  onCheck: () => void;
}

function TerminalSteps({ terminal }: { terminal: OpenedTerminal }) {
  return (
    <ol className="flex list-decimal flex-col gap-2 pl-5 text-dense">
      <li>
        <span>{words.stepFolder}</span>
        <code className="mt-1 block font-mono text-xs break-all text-ink-muted">
          {terminal.directory}
        </code>
      </li>
      <li>
        <span>{words.stepCommand}</span>
        <CommandToCopy command={terminal.command} />
      </li>
    </ol>
  );
}

interface HandoffButtonsProps {
  checking: boolean;
  onCheck: () => void;
  onClose: () => void;
}

function HandoffButtons({ checking, onCheck, onClose }: HandoffButtonsProps) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={checking} onClick={onCheck}>
        {checking ? words.checking : words.check}
      </Button>
      <Button size="sm" variant="ghost" onClick={onClose}>
        {words.close}
      </Button>
    </span>
  );
}

export function TerminalHandoffPanel({ handoff, checking, onCheck }: TerminalHandoffPanelProps) {
  const headingId = useId();
  const region = useRef<HTMLElement>(null);
  const { state } = handoff;
  const opened = state.kind === 'sent' || state.kind === 'shown' ? state : null;
  const openedId = opened?.terminal.terminalId ?? null;

  useEffect(() => {
    if (openedId === null) return;
    region.current?.scrollIntoView({ block: 'nearest' });
    region.current?.focus({ preventScroll: true });
  }, [openedId]);

  if (state.kind === 'opening') return <SkeletonRows label={words.opening} rows={2} />;
  if (state.kind === 'failed') {
    return (
      <FailureNotice
        summary={words.openFailed}
        error={state.error}
        onRetry={() => {
          handoff.open(state.purpose);
        }}
      />
    );
  }
  if (opened === null) return null;

  return (
    <section
      ref={region}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
    >
      <h3 id={headingId} className="text-dense font-semibold">
        {opened.kind === 'sent' ? words.sentTitle : words.yoursTitle}
      </h3>
      {opened.kind === 'sent' ? (
        <p className="text-dense text-pretty">{words.sent}</p>
      ) : (
        <TerminalSteps terminal={opened.terminal} />
      )}
      <p className="text-dense text-pretty text-ink-muted">{words.stepCheck}</p>
      <HandoffButtons checking={checking} onCheck={onCheck} onClose={handoff.close} />
    </section>
  );
}
