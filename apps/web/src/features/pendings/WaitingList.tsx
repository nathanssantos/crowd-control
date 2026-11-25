import { panelWaiting, type PanelWaiting, pendingsInOrder } from '@crowd-control/core';
import type { Pending } from '@crowd-control/protocol';
import { Badge, Button, TextLink } from '@crowd-control/ui';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { accountLabel } from '../accounts/accountWords.ts';
import { useShellActions } from '../shell/shellActions.ts';
import { TerminalWaits } from '../terminals/TerminalWaits.tsx';
import { PendingRow } from './PendingRow.tsx';

const words = messages.pendings;

interface ProjectGroup {
  projectId: string;
  name: string;
  pendings: Pending[];
}

function PanelRow({ waiting, onFollow }: { waiting: PanelWaiting; onFollow?: () => void }) {
  const { openAccounts } = useShellActions();
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-3">
      {waiting.kind === 'session_failed' ? (
        <>
          <span>
            <Badge tone="danger">{words.sessionFailed}</Badge>
          </span>
          <span className="text-sm font-medium wrap-break-word">{waiting.title}</span>
          <TextLink asChild className="self-start text-dense max-shell:min-h-11">
            <Link
              to={`/sessions/${encodeURIComponent(waiting.sessionId)}`}
              {...(onFollow === undefined ? {} : { onClick: onFollow })}
            >
              {words.openSession}
            </Link>
          </TextLink>
        </>
      ) : (
        <>
          <span>
            <Badge>{words.accountSignedOut}</Badge>
          </span>
          <span className="text-sm font-medium wrap-break-word">
            {accountLabel({ label: waiting.label })}
          </span>
          <Button
            size="sm"
            className="self-start"
            onClick={() => {
              onFollow?.();
              openAccounts(waiting.accountId);
            }}
          >
            {words.signIn(accountLabel({ label: waiting.label }))}
          </Button>
        </>
      )}
    </li>
  );
}

export interface WaitingListProps {
  checking: boolean;
  onCheckAgain: (projectId: string) => void;
  onFollow?: () => void;
}

export function WaitingList({ checking, onCheckAgain, onFollow }: WaitingListProps) {
  const workspace = usePanelStore((state) => state.workspace);
  const { openRequestDialog } = useShellActions();
  const groups = useMemo(() => {
    const byProject = new Map<string, ProjectGroup>();
    for (const pending of pendingsInOrder(workspace)) {
      const name = workspace.projects[pending.projectId]?.name ?? pending.projectId;
      const group = byProject.get(pending.projectId) ?? {
        projectId: pending.projectId,
        name,
        pendings: [],
      };
      group.pendings.push(pending);
      byProject.set(pending.projectId, group);
    }
    return [...byProject.values()];
  }, [workspace]);
  const ofThePanel = useMemo(() => panelWaiting(workspace), [workspace]);

  const ask = (pending: Pending, request: string) => {
    onFollow?.();
    openRequestDialog({ projectId: pending.projectId, text: request });
  };

  return (
    <>
      <TerminalWaits {...(onFollow === undefined ? {} : { onFollow })} />
      {groups.map((group) => (
        <div key={group.projectId} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">
            {group.name}
          </h3>
          <ul className="flex flex-col gap-2">
            {group.pendings.map((pending) => (
              <PendingRow
                key={pending.id}
                pending={pending}
                checking={checking}
                onAsk={ask}
                onCheckAgain={onCheckAgain}
                {...(onFollow === undefined ? {} : { onFollow })}
              />
            ))}
          </ul>
        </div>
      ))}
      {ofThePanel.length === 0 ? null : (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">
            {words.panelGroup}
          </h3>
          <ul className="flex flex-col gap-2">
            {ofThePanel.map((waiting) => (
              <PanelRow
                key={waiting.id}
                waiting={waiting}
                {...(onFollow === undefined ? {} : { onFollow })}
              />
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
