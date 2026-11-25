import type { AdoptConversationBody, Conversation } from '@crowd-control/protocol';
import {
  Badge,
  Banner,
  BranchIcon,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  HistoryIcon,
  RadioGroup,
  RadioOption,
  SkeletonRows,
  Spinner,
  TextField,
  Tooltip,
  WarningIcon,
} from '@crowd-control/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { formatBytes, formatFullDate, formatRelativeTime } from '../../lib/format.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { conversationsMatching } from './conversationSearch.ts';

type AdoptionMode = NonNullable<AdoptConversationBody['mode']>;

function isAdoptionMode(value: string): value is AdoptionMode {
  return value === 'continue' || value === 'fork';
}

function titleOf(conversation: Conversation): string {
  return conversation.title || conversation.firstPrompt || messages.history.untitled;
}

function ConversationFacts({ conversation, now }: { conversation: Conversation; now: number }) {
  const changed = formatRelativeTime(conversation.lastModifiedAt, now);
  const fullDate = formatFullDate(conversation.lastModifiedAt);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-7.5 text-xs text-ink-muted">
      {changed === null || fullDate === null ? null : (
        <Tooltip content={fullDate}>
          <time dateTime={conversation.lastModifiedAt}>
            {changed}
            <span className="sr-only">, {fullDate}</span>
          </time>
        </Tooltip>
      )}
      {conversation.gitBranch === null ? null : (
        <span className="inline-flex items-center gap-1 font-mono">
          <BranchIcon size="small" />
          <span className="sr-only">{messages.history.branchLabel}</span>
          {conversation.gitBranch}
        </span>
      )}
      {conversation.sizeBytes === null ? null : (
        <span className="tabular-nums">{formatBytes(conversation.sizeBytes)}</span>
      )}
      {conversation.adoptedSessionId === null ? null : (
        <Badge tone="accent">{messages.history.adopted}</Badge>
      )}
    </span>
  );
}

export interface ConversationHistoryDialogProps {
  projectId: string;
  onClose: () => void;
}

export function ConversationHistoryDialog({ projectId, onClose }: ConversationHistoryDialogProps) {
  const client = useApiClient();
  const navigate = useNavigate();
  const [openedAt] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<AdoptionMode>('continue');
  const [main, setMain] = useState(true);
  const requestInFlight = useRef(false);

  const listing = useQuery({
    queryKey: ['conversations', projectId],
    queryFn: () => client.conversations(projectId),
  });
  const conversations = useMemo(() => listing.data ?? [], [listing.data]);
  const shown = useMemo(
    () => conversationsMatching(conversations, search),
    [conversations, search],
  );
  const selected = conversations.find((item) => item.claudeSessionId === selectedId) ?? null;

  const openSession = (sessionId: string) => {
    onClose();
    void navigate(`/sessions/${encodeURIComponent(sessionId)}`);
  };

  const adoption = useMutation({
    mutationFn: (body: AdoptConversationBody) => client.adoptConversation(projectId, body),
    onSuccess: (response) => {
      signalGuide('conversation-adopted');
      openSession(response.sessionId);
    },
    onError: () => {
      requestInFlight.current = false;
    },
  });

  useEffect(() => {
    signalGuide('history-dialog-opened');
  }, []);

  const select = (claudeSessionId: string) => {
    const conversation = conversations.find((item) => item.claudeSessionId === claudeSessionId);
    if (!conversation) return;
    setSelectedId(claudeSessionId);
    setMode(conversation.recentlyActive ? 'fork' : 'continue');
    signalGuide('conversation-selected');
  };

  const open = () => {
    if (selected === null) return;
    if (selected.adoptedSessionId !== null) {
      openSession(selected.adoptedSessionId);
      return;
    }
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    adoption.mutate({ claudeSessionId: selected.claudeSessionId, mode, main });
  };

  const importing = adoption.isPending;
  const choosesHowToOpen = selected !== null && selected.adoptedSessionId === null;

  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      title={messages.history.title}
      description={messages.history.description}
      closeLabel={messages.close}
      size="lg"
      footer={
        <>
          {importing ? (
            <p role="status" className="mr-auto flex items-center gap-2 text-dense text-ink-muted">
              <Spinner />
              {messages.history.importing}
            </p>
          ) : null}
          <span data-tour="history-open" className="inline-flex">
            <Button variant="primary" disabled={selected === null || importing} onClick={open}>
              {messages.history.open}
            </Button>
          </span>
        </>
      }
    >
      {listing.isPending ? (
        <SkeletonRows label={messages.history.loading} rows={4} />
      ) : listing.isError ? (
        <FailureNotice
          summary={messages.history.loadFailed}
          error={listing.error}
          onRetry={() => {
            void listing.refetch();
          }}
        />
      ) : conversations.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon />}
          title={messages.history.emptyTitle}
          description={messages.history.emptyDescription}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <TextField
            label={messages.history.search}
            search
            placeholder={messages.history.searchPlaceholder}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
          <div
            data-tour="history-list"
            className="relative max-h-64 shrink-0 overflow-y-auto rounded-md border border-line bg-surface p-3"
          >
            {shown.length === 0 ? (
              <p className="text-dense text-ink-muted">{messages.history.noMatch}</p>
            ) : (
              <RadioGroup
                label={messages.history.listLabel}
                labelHidden
                value={selectedId}
                disabled={importing}
                onValueChange={select}
              >
                {shown.map((conversation) => (
                  <RadioOption
                    key={conversation.claudeSessionId}
                    value={conversation.claudeSessionId}
                    label={titleOf(conversation)}
                  >
                    <ConversationFacts conversation={conversation} now={openedAt} />
                  </RadioOption>
                ))}
              </RadioGroup>
            )}
          </div>
          {choosesHowToOpen ? (
            <div data-tour="history-mode" className="flex flex-col gap-4">
              {selected.recentlyActive ? (
                <Banner tone="neutral" role="alert" icon={<WarningIcon active />}>
                  {messages.history.recentlyActive}
                </Banner>
              ) : null}
              <RadioGroup
                label={messages.history.modeLabel}
                value={mode}
                disabled={importing}
                onValueChange={(value) => {
                  if (isAdoptionMode(value)) setMode(value);
                }}
              >
                <RadioOption
                  value="continue"
                  label={messages.history.continue}
                  description={messages.history.continueDescription}
                />
                <RadioOption
                  value="fork"
                  label={messages.history.fork}
                  description={messages.history.forkDescription}
                />
              </RadioGroup>
              <Checkbox
                label={messages.history.makeMain}
                checked={main}
                disabled={importing}
                onCheckedChange={setMain}
              />
            </div>
          ) : null}
          {adoption.isError ? (
            <FailureNotice summary={messages.history.failed} error={adoption.error} />
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
