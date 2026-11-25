import type { OpenedTerminal } from '@crowd-control/protocol';
import {
  Button,
  CommandIcon,
  DoneIcon,
  EmptyState,
  ProblemIcon,
  SkeletonRows,
  Spinner,
  StateChip,
  StoppedIcon,
  type TerminalLink,
  type TerminalScreen,
  type TerminalSize,
} from '@crowd-control/ui';
import { useRef } from 'react';
import { FailureNotice } from '../../../components/FailureNotice.tsx';
import { messages } from '../../../messages.ts';
import { useApiClient } from '../../../panelContext.ts';
import { TerminalHistory } from './TerminalHistory.tsx';
import { terminalScreen } from './terminalLoader.ts';
import type { TerminalDesk, TerminalDeskState } from './useTerminalDesk.ts';

const words = messages.terminal;

function StateOfCommand({ state }: { state: TerminalDeskState }) {
  if (state.kind === 'running') {
    return <StateChip tone="accent" icon={<Spinner label="" />} label={words.running} />;
  }
  if (state.kind !== 'ended') return null;
  if (state.exitCode === null) {
    return (
      <StateChip tone="muted" icon={<StoppedIcon size="small" />} label={words.disconnected} />
    );
  }
  return state.exitCode === 0 ? (
    <StateChip tone="success" icon={<DoneIcon size="small" />} label={words.finished} />
  ) : (
    <StateChip
      tone="danger"
      icon={<ProblemIcon size="small" />}
      label={words.finishedWithError(state.exitCode)}
    />
  );
}

function Screen({
  terminal,
  desk,
  onLeave,
}: {
  terminal: OpenedTerminal;
  desk: TerminalDesk;
  onLeave: () => void;
}) {
  const client = useApiClient();
  const render = terminalScreen.useValue();
  if (render === null) return <SkeletonRows label={words.opening} rows={6} />;

  const connect = (screen: TerminalScreen, size: TerminalSize): TerminalLink => {
    let over = false;
    const finish = (exitCode: number | null) => {
      if (over) return;
      over = true;
      desk.ended(exitCode);
    };
    const connection = client.connectTerminal(terminal.terminalId, size, {
      onMessage: (message) => {
        if (message.type === 'output') screen.write(message.data);
        else finish(message.exitCode);
      },
      onClose: () => {
        finish(null);
      },
    });
    return {
      input: connection.input,
      resize: connection.resize,
      close: () => {
        over = true;
        connection.close();
      },
    };
  };

  return render({
    key: terminal.terminalId,
    label: words.screenLabel(terminal.command),
    connect,
    onLeave,
    className: 'h-terminal rounded-lg border border-line p-2',
  });
}

export interface TerminalPanelProps {
  desk: TerminalDesk;
}

export function TerminalPanel({ desk }: TerminalPanelProps) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const { state } = desk;
  const shown = state.kind === 'running' || state.kind === 'ended' ? state : null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-dense text-pretty text-ink-muted">{words.purposeOnly}</p>
      {state.kind === 'none' ? (
        <EmptyState
          icon={<CommandIcon />}
          title={words.none}
          description={words.noneHint}
          className="rounded-lg border border-line"
        />
      ) : null}
      {state.kind === 'opening' ? <SkeletonRows label={words.opening} rows={6} /> : null}
      {state.kind === 'failed' ? (
        <FailureNotice
          summary={words.openFailed}
          error={state.error}
          onRetry={() => {
            desk.open(state.purpose);
          }}
        />
      ) : null}
      {shown === null ? null : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="flex min-w-0 flex-1 basis-56 flex-col">
              <code className="font-mono text-dense font-medium break-all">
                {shown.terminal.command}
              </code>
              <span className="font-mono text-xs break-all text-ink-muted">
                {shown.terminal.directory}
              </span>
            </span>
            <span role="status">
              <StateOfCommand state={state} />
            </span>
            {shown.kind === 'ended' ? (
              <Button
                size="sm"
                onClick={() => {
                  desk.open(shown.purpose);
                }}
              >
                {words.again}
              </Button>
            ) : null}
            <Button ref={closeButton} size="sm" variant="ghost" onClick={desk.close}>
              {words.close}
            </Button>
          </div>
          <Screen
            terminal={shown.terminal}
            desk={desk}
            onLeave={() => {
              closeButton.current?.focus();
            }}
          />
          <p className="text-xs text-ink-muted">{words.leaveHint}</p>
        </div>
      )}
      <TerminalHistory />
    </div>
  );
}
