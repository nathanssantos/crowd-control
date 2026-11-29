import type { Connection, ConnectionState } from '@crowd-control/protocol';
import {
  Button,
  DoneIcon,
  IdleIcon,
  ProblemIcon,
  StateChip,
  TextLink,
  type Tone,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { messages } from '../../messages.ts';
import { MACHINE_PATH } from '../../screenPaths.ts';
import { connectionSentence } from './connectionWords.ts';

const words = messages.connections;

const STATE_LOOKS: Record<ConnectionState, { tone: Tone; icon: ReactNode }> = {
  ok: { tone: 'success', icon: <DoneIcon size="small" /> },
  error: { tone: 'danger', icon: <ProblemIcon size="small" /> },
  not_configured: { tone: 'neutral', icon: <IdleIcon size="small" /> },
};

function Fix({
  connection,
  onGoToKey,
}: {
  connection: Connection;
  onGoToKey: (name: string) => void;
}) {
  const { fix } = connection;
  if (fix === null) return null;
  if (fix.kind === 'certificate') {
    return (
      <TextLink asChild className="text-dense max-shell:min-h-11">
        <Link to={MACHINE_PATH}>{words.goToMachine}</Link>
      </TextLink>
    );
  }
  return (
    <Button
      size="sm"
      onClick={() => {
        onGoToKey(fix.key);
      }}
    >
      {words.goToKey(fix.key)}
    </Button>
  );
}

export interface ConnectionListProps {
  connections: Connection[];
  onGoToKey: (name: string) => void;
}

export function ConnectionList({ connections, onGoToKey }: ConnectionListProps) {
  return (
    <ul aria-label={words.label} className="flex flex-col divide-y divide-line">
      {connections.map((connection) => {
        const look = STATE_LOOKS[connection.state];
        const sentence = connectionSentence(connection);
        return (
          <li key={connection.source} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
            <span className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-dense font-medium">{words.sources[connection.source]}</span>
                {connection.provider === null ? null : (
                  <span className="font-mono text-xs text-ink-muted">{connection.provider}</span>
                )}
              </span>
              {sentence === null ? null : (
                <span className="text-dense wrap-break-word text-ink-muted">{sentence}</span>
              )}
              {connection.fix !== null && connection.message !== null ? (
                <span className="font-mono text-xs wrap-break-word text-ink-muted">
                  {connection.message}
                </span>
              ) : null}
            </span>
            <span className="flex flex-wrap items-center gap-3">
              <StateChip tone={look.tone} icon={look.icon} label={words.states[connection.state]} />
              <Fix connection={connection} onGoToKey={onGoToKey} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
