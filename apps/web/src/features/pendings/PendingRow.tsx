import { pendingKey } from '@crowd-control/core';
import type { Pending } from '@crowd-control/protocol';
import { Badge, Button, cx, DoneIcon, OutsideLinkIcon, TextLink } from '@crowd-control/ui';
import { Link } from 'react-router';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';
import { loopPath } from '../loops/loopStatus.ts';
import { pendingChip, pendingReference, pendingRequest, pendingTitle } from './pendingWords.ts';
import { ResolveAction } from './ResolveAction.tsx';

const words = messages.pendings;

export interface PendingRowProps {
  pending: Pending;
  checking: boolean;
  iconActions: boolean;
  onAsk: (pending: Pending, request: string) => void;
  onCheckAgain: (projectId: string) => void;
  onConclude: (pending: Pending) => void;
  onResolved: () => void;
  onFollow?: () => void;
}

export function PendingRow({
  pending,
  checking,
  iconActions,
  onAsk,
  onCheckAgain,
  onConclude,
  onResolved,
  onFollow,
}: PendingRowProps) {
  const request = pendingRequest(pending);
  const reference = pendingReference(pending);
  const title = pendingTitle(pending);
  const outside = pending.url !== null && isExternalHref(pending.url) ? pending.url : null;
  return (
    <li
      className={cx(
        'flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-3',
        pending.stale && 'opacity-70',
      )}
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge tone="accent">{pendingChip(pending)}</Badge>
        <span className="font-mono text-xs font-medium">{reference}</span>
        {pending.stale ? <Badge>{words.stale}</Badge> : null}
      </span>
      {title === null ? null : <span className="text-sm font-medium wrap-break-word">{title}</span>}
      {pending.detail === null || pending.detail === '' ? null : (
        <span className="text-dense wrap-break-word text-ink-muted">{pending.detail}</span>
      )}
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {pending.kind === 'loop_paused' ? (
          <TextLink asChild className="text-dense max-shell:min-h-11">
            <Link
              to={loopPath(pending.projectId, pending.reference)}
              {...(onFollow === undefined ? {} : { onClick: onFollow })}
            >
              {words.openLoop}
            </Link>
          </TextLink>
        ) : outside === null ? null : (
          <TextLink
            href={outside}
            target="_blank"
            rel="noopener noreferrer"
            className="text-dense max-shell:min-h-11"
          >
            {words.openAtSource}
            <OutsideLinkIcon size="small" />
          </TextLink>
        )}
        {request === null ? (
          <Button
            size="sm"
            disabled={checking}
            onClick={() => {
              onCheckAgain(pending.projectId);
            }}
          >
            {words.checkAgain}
          </Button>
        ) : (
          <Button
            size="sm"
            aria-label={words.askAbout(reference)}
            onClick={() => {
              onAsk(pending, request);
            }}
          >
            {words.ask}
          </Button>
        )}
        {pending.kind === 'loop_paused' ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={messages.loops.concludeNamed(reference)}
            onClick={() => {
              onConclude(pending);
            }}
          >
            <DoneIcon />
            {messages.loops.conclude}
          </Button>
        ) : null}
        <ResolveAction
          waitingKey={pendingKey(pending)}
          reference={reference}
          iconOnly={iconActions}
          onResolved={onResolved}
        />
      </span>
    </li>
  );
}
