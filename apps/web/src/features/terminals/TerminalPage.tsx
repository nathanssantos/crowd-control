import { applyToTranscript, emptyTranscript } from '@crowd-control/core';
import type { TerminalSession } from '@crowd-control/protocol';
import {
  Badge,
  Banner,
  Button,
  EmptyState,
  SkeletonRows,
  TerminalIcon,
  Tooltip,
  WaitingIcon,
} from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { Conversation } from '../session/Conversation.tsx';
import { TerminalActivity } from './TerminalActivity.tsx';
import { TerminalQuestion } from './TerminalQuestion.tsx';
import { TerminalStateChip } from './TerminalStateChip.tsx';
import { terminalTitle, waitKind } from './terminalWords.ts';

const words = messages.terminals;

function TerminalConversation({ terminal }: { terminal: TerminalSession }) {
  const client = useApiClient();
  const history = useQuery({
    queryKey: ['terminal-events', terminal.id, terminal.lastActivityAt],
    queryFn: () => client.fleet.terminalEvents(terminal.id),
    placeholderData: (previous) => previous,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const transcript = useMemo(
    () => (history.data ?? []).reduce(applyToTranscript, emptyTranscript(terminal.id)),
    [history.data, terminal.id],
  );
  if (history.data === undefined) {
    return (
      <div className="flex min-h-40 flex-1 items-center justify-center p-6">
        {history.isError ? (
          <FailureNotice
            summary={words.loadFailed}
            error={history.error}
            onRetry={() => {
              void history.refetch();
            }}
          />
        ) : (
          <SkeletonRows label={words.loading} rows={6} className="w-full max-w-3xl self-start" />
        )}
      </div>
    );
  }
  return <Conversation transcript={transcript} workingSince={null} reveal={null} />;
}

function TerminalView({ terminal }: { terminal: TerminalSession }) {
  const projectName = usePanelStore((state) => state.workspace.projects[terminal.projectId]?.name);
  const title = terminalTitle(terminal);
  useDocumentTitle(title);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-col gap-2 border-b border-line bg-surface px-4 py-3">
        <p className="flex items-center gap-x-2 text-xs text-ink-muted">
          {projectName === undefined ? null : <span className="truncate">{projectName}</span>}
          <Badge>{words.badge}</Badge>
          <Badge>{words.readOnly}</Badge>
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-title">{title}</h1>
          <TerminalStateChip state={terminal.state} />
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
          <Tooltip content={terminal.directory}>
            <span className="max-w-full truncate font-mono">{terminal.directory}</span>
          </Tooltip>
          <TerminalActivity terminal={terminal} />
        </p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        <TerminalConversation terminal={terminal} />
      </div>
      <div className="flex shrink-0 flex-col gap-3 border-t border-line bg-surface px-4 py-3">
        <div className="mx-auto flex max-h-80 w-full max-w-3xl flex-col gap-3 overflow-y-auto">
          {terminal.waiting === null ? null : (
            <section
              aria-label={waitKind(terminal.waiting)}
              className="flex flex-col gap-2 rounded-lg border border-l-4 border-attention/45 border-l-attention bg-attention-soft p-4"
            >
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-label text-attention-ink uppercase">
                <WaitingIcon active size="small" />
                {waitKind(terminal.waiting)}
              </p>
              <TerminalQuestion wait={terminal.waiting} />
              <p className="text-dense text-attention-ink">{words.answerThere}.</p>
            </section>
          )}
          <Banner tone="neutral" icon={<TerminalIcon />}>
            {words.readOnlyNote}
          </Banner>
        </div>
      </div>
    </div>
  );
}

export function TerminalPage() {
  const { terminalId } = useParams();
  const terminal = usePanelStore((state) =>
    terminalId === undefined ? undefined : state.workspace.terminals[terminalId],
  );
  if (terminal === undefined) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <EmptyState
          icon={<TerminalIcon />}
          title={words.closedTitle}
          description={words.closedDescription}
          action={
            <Button asChild>
              <Link to="/">{messages.session.backHome}</Link>
            </Button>
          }
        />
      </div>
    );
  }
  return <TerminalView key={terminal.id} terminal={terminal} />;
}
