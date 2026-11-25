import { attentionInOrder, waitingCount, waitingTerminals } from '@crowd-control/core';
import type { AttentionItem } from '@crowd-control/protocol';
import { CheckIcon, cx, FOCUS_RING, Popover, PulseDot } from '@crowd-control/ui';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { identityOfAsker } from '../../lib/agentIdentity.ts';
import { formatRelativeTime } from '../../lib/format.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { useSourceCheck } from '../pendings/useSourceCheck.ts';
import { WaitingList } from '../pendings/WaitingList.tsx';
import { attentionTarget } from './attentionTarget.ts';
import { attentionTitle, isBlockedByAutoMode } from './permissionDetail.ts';

function kindOf(item: AttentionItem): string {
  if (isBlockedByAutoMode(item)) return messages.shell.inboxKinds.blocked;
  return messages.shell.inboxKinds[item.kind];
}

const MS_PER_MINUTE = 1000 * 60; // 60 s

function waitingText(createdAt: string, now: number): string | null {
  const since = formatRelativeTime(createdAt, now);
  if (since === null) return null;
  const justArrived = now - Date.parse(createdAt) < MS_PER_MINUTE;
  return justArrived ? messages.shell.inboxJustArrived : messages.shell.inboxWaiting(since);
}

interface InboxRowProps {
  item: AttentionItem;
  now: number;
  onFollow: () => void;
}

function InboxRow({ item, now, onFollow }: InboxRowProps) {
  const session = usePanelStore((state) => state.workspace.sessions[item.sessionId]);
  const projectName = usePanelStore((state) => state.workspace.projects[item.projectId]?.name);
  const waiting = waitingText(item.createdAt, now);
  return (
    <li>
      <Link
        {...attentionTarget(item)}
        onClick={onFollow}
        className={cx(
          'flex flex-col gap-1 rounded-md px-2 py-2 transition-colors duration-150 hover:bg-raised',
          FOCUS_RING,
        )}
      >
        <span className="text-sm font-medium wrap-break-word">
          {session?.title ?? attentionTitle(item)}
        </span>
        <AgentIdentityLine identity={identityOfAsker(item.asker, session)} />
        <span className="flex flex-wrap gap-x-1.5 text-xs text-ink-muted">
          {projectName === undefined ? null : (
            <>
              <span>{projectName}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{kindOf(item)}</span>
          {waiting === null ? null : (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{waiting}</span>
            </>
          )}
        </span>
      </Link>
    </li>
  );
}

function InboxRows({ items, onFollow }: { items: AttentionItem[]; onFollow: () => void }) {
  const [openedAt] = useState(() => Date.now());
  const now = useNow() ?? openedAt;
  return (
    <ul className="-mx-2 flex flex-col gap-0.5">
      {items.map((item) => (
        <InboxRow key={item.id} item={item} now={now} onFollow={onFollow} />
      ))}
    </ul>
  );
}

export function AttentionInbox() {
  const workspace = usePanelStore((state) => state.workspace);
  const items = useMemo(() => attentionInOrder(workspace), [workspace]);
  const waiting = waitingCount(workspace);
  const sources = useSourceCheck();
  const [open, setOpen] = useState(false);
  const agentsAsk = items.length > 0 || waitingTerminals(workspace).length > 0;
  const close = () => {
    setOpen(false);
  };

  if (waiting === 0) {
    return (
      <span className="hidden items-center gap-1.5 text-dense whitespace-nowrap text-ink-muted shell:inline-flex">
        <CheckIcon />
        {messages.shell.noAttention}
      </span>
    );
  }
  return (
    <Popover
      title={messages.shell.inboxTitle}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          data-tour="waiting-button"
          className={cx(
            'inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-dense font-medium',
            'whitespace-nowrap tabular-nums max-shell:min-h-11',
            agentsAsk ? 'bg-attention-soft text-attention-ink' : 'bg-accent-soft text-accent-ink',
            FOCUS_RING,
          )}
        >
          {agentsAsk ? <PulseDot className="text-attention" /> : null}
          <span className="shell:hidden" aria-hidden="true">
            {waiting}
          </span>
          <span className="sr-only shell:not-sr-only">
            {messages.shell.attentionCount(waiting)}
          </span>
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        {items.length > 0 ? <InboxRows items={items} onFollow={close} /> : null}
        <WaitingList
          checking={sources.checking}
          iconActions
          onCheckAgain={(projectId) => {
            sources.check([projectId]);
          }}
          onFollow={close}
        />
      </div>
    </Popover>
  );
}
