import { Button, Dialog } from '@crowd-control/ui';
import { use, useRef } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { useLoopActions } from './useLoopActions.ts';

const words = messages.loops;

export interface ResumeLoopDialogProps {
  projectId: string;
  scope: string;
  title: string;
  itemsInProgress: number;
  onClose: () => void;
}

export function ResumeLoopDialog({
  projectId,
  scope,
  title,
  itemsInProgress,
  onClose,
}: ResumeLoopDialogProps) {
  const shell = use(ShellActionsContext);
  const actions = useLoopActions(projectId, scope);
  const cancel = useRef<HTMLButtonElement>(null);
  const resuming = actions.changing !== null;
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
      title={words.resume}
      description={title}
      closeLabel={messages.close}
      size="md"
      footer={
        <>
          <Button ref={cancel} variant="ghost" className="ml-auto" onClick={onClose}>
            {words.cancel}
          </Button>
          <Button
            disabled={resuming}
            onClick={() => {
              actions.resume(onClose);
            }}
          >
            {resuming ? words.resuming : words.resumeOnly}
          </Button>
          {shell === null ? null : (
            <Button
              variant="primary"
              disabled={resuming}
              onClick={() => {
                actions.resume(() => {
                  onClose();
                  shell.openRequestDialog({
                    projectId,
                    text: words.driveRequest(scope),
                    inNewSession: true,
                  });
                });
              }}
            >
              {words.resumeAndAsk}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">{words.resumeDescription}</p>
        {itemsInProgress === 0 ? null : (
          <p className="text-sm text-ink-muted">{words.resumeItemsInProgress(itemsInProgress)}</p>
        )}
        {actions.failed ? (
          <FailureNotice summary={words.changeFailed} error={actions.error} />
        ) : null}
      </div>
    </Dialog>
  );
}
