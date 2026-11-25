import { dismissedPendings, panelWaiting, pendingKey, pendingsInOrder } from '@crowd-control/core';
import type { Pending } from '@crowd-control/protocol';
import { useMemo, useState } from 'react';
import { dismissedPanelWaiting } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { ConcludeLoopByKey } from '../loops/ConcludeLoopByKey.tsx';
import { useShellActions } from '../shell/shellActions.ts';
import { PanelRow } from './PanelRow.tsx';
import { TerminalWaits } from '../terminals/TerminalWaits.tsx';
import { PendingRow } from './PendingRow.tsx';
import { panelWaitingTitle, pendingReference, pendingTitle } from './pendingWords.ts';
import type { ResolvedItem } from './ResolvedItems.tsx';
import { WaitingGroup } from './WaitingGroup.tsx';

const words = messages.pendings;

function resolvedPending(pending: Pending): ResolvedItem {
  return {
    key: pendingKey(pending),
    reference: pendingReference(pending),
    title: pendingTitle(pending),
  };
}

export interface WaitingListProps {
  checking: boolean;
  onCheckAgain: (projectId: string) => void;
  iconActions?: boolean;
  onFollow?: () => void;
}

export function WaitingList({
  checking,
  onCheckAgain,
  iconActions = false,
  onFollow,
}: WaitingListProps) {
  const workspace = usePanelStore((state) => state.workspace);
  const { openRequestDialog } = useShellActions();
  const [toConclude, setToConclude] = useState<Pending | null>(null);
  const groups = useMemo(() => {
    const waiting = pendingsInOrder(workspace);
    const resolved = dismissedPendings(workspace);
    const ofProject = (pendings: Pending[], projectId: string) =>
      pendings.filter((pending) => pending.projectId === projectId);
    return [...new Set([...waiting, ...resolved].map((pending) => pending.projectId))]
      .map((projectId) => ({
        projectId,
        name: workspace.projects[projectId]?.name ?? projectId,
        pendings: ofProject(waiting, projectId),
        resolved: ofProject(resolved, projectId).map(resolvedPending),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [workspace]);
  const ofThePanel = useMemo(() => panelWaiting(workspace), [workspace]);
  const resolvedOfThePanel = useMemo(
    () =>
      dismissedPanelWaiting(workspace).map((waiting) => ({
        key: waiting.id,
        reference: null,
        title: panelWaitingTitle(waiting),
      })),
    [workspace],
  );
  const follow = onFollow === undefined ? {} : { onFollow };

  const ask = (pending: Pending, request: string) => {
    onFollow?.();
    openRequestDialog({ projectId: pending.projectId, text: request });
  };

  return (
    <>
      <TerminalWaits {...(onFollow === undefined ? {} : { onFollow })} />
      {groups.map((group) => (
        <WaitingGroup
          key={group.projectId}
          name={group.name}
          resolved={group.resolved}
          rows={(onResolved) =>
            group.pendings.map((pending) => (
              <PendingRow
                key={pending.id}
                pending={pending}
                checking={checking}
                iconActions={iconActions}
                onAsk={ask}
                onCheckAgain={onCheckAgain}
                onConclude={setToConclude}
                onResolved={onResolved}
                {...follow}
              />
            ))
          }
        />
      ))}
      {ofThePanel.length === 0 && resolvedOfThePanel.length === 0 ? null : (
        <WaitingGroup
          name={words.panelGroup}
          resolved={resolvedOfThePanel}
          rows={(onResolved) =>
            ofThePanel.map((waiting) => (
              <PanelRow
                key={waiting.id}
                waiting={waiting}
                iconActions={iconActions}
                onResolved={onResolved}
                {...follow}
              />
            ))
          }
        />
      )}
      {toConclude === null ? null : (
        <ConcludeLoopByKey
          projectId={toConclude.projectId}
          scope={toConclude.reference}
          title={toConclude.title}
          onClose={() => {
            setToConclude(null);
          }}
        />
      )}
    </>
  );
}
