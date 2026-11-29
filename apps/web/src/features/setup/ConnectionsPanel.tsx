import type { ConnectionsResponse } from '@crowd-control/protocol';
import { Button, ConnectorIcon, EmptyState, RefreshIcon, SkeletonRows } from '@crowd-control/ui';
import { useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { formatRelativeTime } from '../../lib/format.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { ConnectionList } from './ConnectionList.tsx';
import type { OnceAtATime } from './steps/useOnceAtATime.ts';

const words = messages.connections;

export interface ConnectionsPanelProps {
  response: ConnectionsResponse | undefined;
  loadFailure: unknown;
  checking: OnceAtATime;
  onCheck: () => void;
  onGoToKey: (name: string) => void;
}

interface AvailableConnectionsProps extends Omit<
  ConnectionsPanelProps,
  'response' | 'loadFailure'
> {
  response: ConnectionsResponse;
  now: number;
}

function ConnectionsHeader({ response, checking, onCheck, now }: AvailableConnectionsProps) {
  const checked = response.checkedAt === null ? null : formatRelativeTime(response.checkedAt, now);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <p className="min-w-0 flex-1 basis-64 text-dense text-pretty text-ink-muted">
        {messages.setup.proofIntro}
      </p>
      <span className="flex flex-wrap items-center gap-3">
        {checked === null || checking.busy ? null : (
          <span className="text-xs text-ink-muted tabular-nums">{words.checked(checked)}</span>
        )}
        <Button size="sm" disabled={checking.busy} onClick={onCheck}>
          <RefreshIcon size="button" />
          {checking.busy ? words.checking : words.check}
        </Button>
      </span>
    </div>
  );
}

function AvailableConnections(props: AvailableConnectionsProps) {
  const { response, checking, onGoToKey } = props;
  return (
    <>
      <ConnectionsHeader {...props} />
      {checking.failure === null ? null : (
        <FailureNotice summary={words.failed} error={checking.failure} />
      )}
      {checking.busy ? <SkeletonRows label={words.checking} rows={4} /> : null}
      {!checking.busy && response.checkedAt === null && checking.failure === null ? (
        <EmptyState icon={<ConnectorIcon />} title={words.never} />
      ) : null}
      {checking.busy || response.checkedAt === null ? null : (
        <ConnectionList connections={response.connections} onGoToKey={onGoToKey} />
      )}
    </>
  );
}

export function ConnectionsPanel({ response, loadFailure, ...rest }: ConnectionsPanelProps) {
  const [openedAt] = useState(() => Date.now());
  const now = useNow() ?? openedAt;
  if (response === undefined) {
    return loadFailure === null ? (
      <SkeletonRows label={messages.loading} rows={4} />
    ) : (
      <FailureNotice summary={words.failed} error={loadFailure} />
    );
  }
  if (!response.available) {
    return <EmptyState icon={<ConnectorIcon />} title={words.unavailable} />;
  }
  return <AvailableConnections {...rest} response={response} now={now} />;
}
