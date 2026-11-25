import type { PanelWaiting } from '@crowd-control/core';
import { Badge, Button, TextLink } from '@crowd-control/ui';
import { Link } from 'react-router';
import { messages } from '../../messages.ts';
import { useShellActions } from '../shell/shellActions.ts';
import { panelWaitingTitle } from './pendingWords.ts';
import { ResolveAction } from './ResolveAction.tsx';

const words = messages.pendings;

export interface PanelRowProps {
  waiting: PanelWaiting;
  iconActions: boolean;
  onResolved: () => void;
  onFollow?: () => void;
}

export function PanelRow({ waiting, iconActions, onResolved, onFollow }: PanelRowProps) {
  const { openAccounts } = useShellActions();
  const title = panelWaitingTitle(waiting);
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-3">
      <span>
        {waiting.kind === 'session_failed' ? (
          <Badge tone="danger">{words.sessionFailed}</Badge>
        ) : (
          <Badge>{words.accountSignedOut}</Badge>
        )}
      </span>
      <span className="text-sm font-medium wrap-break-word">{title}</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {waiting.kind === 'session_failed' ? (
          <TextLink asChild className="text-dense max-shell:min-h-11">
            <Link
              to={`/sessions/${encodeURIComponent(waiting.sessionId)}`}
              {...(onFollow === undefined ? {} : { onClick: onFollow })}
            >
              {words.openSession}
            </Link>
          </TextLink>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              onFollow?.();
              openAccounts(waiting.accountId);
            }}
          >
            {words.signIn(title)}
          </Button>
        )}
        <ResolveAction
          waitingKey={waiting.id}
          reference={title}
          iconOnly={iconActions}
          onResolved={onResolved}
        />
      </span>
    </li>
  );
}
