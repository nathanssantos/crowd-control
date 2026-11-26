import type { PruneDecision, PruneResponse } from '@crowd-control/protocol';
import { Button, Dialog } from '@crowd-control/ui';
import { useRef } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { useSingleMutation } from '../fleet/useSingleMutation.ts';
import { worktreeName } from './worktreeWords.ts';

const words = messages.worktrees;

export interface PruneDialogProps {
  projectId: string;
  goes: PruneDecision[];
  onPruned: (result: PruneResponse) => void;
  onClose: () => void;
}

export function PruneDialog({ projectId, goes, onPruned, onClose }: PruneDialogProps) {
  const client = useApiClient();
  const cancel = useRef<HTMLButtonElement>(null);
  const prune = useSingleMutation(
    (paths: string[]) => client.fleet.prune(projectId, paths),
    onPruned,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancel.current?.focus();
      }}
      title={words.confirmTitle}
      description={words.confirmQuestion(goes.length)}
      closeLabel={messages.close}
      size="sm"
      footer={
        <>
          <Button ref={cancel} variant="ghost" className="ml-auto" onClick={onClose}>
            {words.cancel}
          </Button>
          <Button
            variant="danger"
            disabled={prune.running}
            onClick={() => {
              prune.run(goes.map((decision) => decision.path));
            }}
          >
            {prune.running ? words.applying : words.confirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {goes.map((decision) => (
            <li key={decision.path} className="flex flex-col gap-0.5 px-3 py-2">
              <span className="font-mono text-dense font-medium break-all">
                {worktreeName(decision)}
              </span>
              <span className="font-mono text-xs break-all text-ink-muted">{decision.path}</span>
              <span className="text-xs text-ink-muted">{words.planActions[decision.action]}</span>
            </li>
          ))}
        </ul>
        <p className="text-dense text-pretty text-ink-muted">{words.confirmKept}</p>
        {prune.failed ? <FailureNotice summary={words.applyFailed} error={prune.error} /> : null}
      </div>
    </Dialog>
  );
}
