import { Button, Dialog } from '@crowd-control/ui';
import { type ReactNode, useRef } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { type LoopActions, useLoopActions } from './useLoopActions.ts';

export interface ConcludeLoopDialogProps {
  projectId: string;
  scope: string;
  title: string;
  openItems: number;
  running: boolean;
  unknown?: boolean;
  onClose: () => void;
  children?: ReactNode;
}

interface ConcludeNotesProps {
  openItems: number;
  running: boolean;
  actions: LoopActions;
  children?: ReactNode;
}

function ConcludeNotes({ openItems, running, actions, children }: ConcludeNotesProps) {
  return (
    <div className="flex flex-col gap-3">
      {children}
      {openItems > 0 ? (
        <p className="text-dense text-ink-muted">{messages.loops.concludeOpenItems(openItems)}</p>
      ) : null}
      {running ? <p className="text-dense text-ink-muted">{messages.loops.runningHint}</p> : null}
      {actions.failed ? (
        <FailureNotice summary={messages.loops.changeFailed} error={actions.error} />
      ) : null}
    </div>
  );
}

export function ConcludeLoopDialog({
  projectId,
  scope,
  title,
  openItems,
  running,
  unknown = false,
  onClose,
  children,
}: ConcludeLoopDialogProps) {
  const actions = useLoopActions(projectId, scope);
  const cancel = useRef<HTMLButtonElement>(null);
  const concluding = actions.changing !== null;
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
      title={messages.loops.conclude}
      description={messages.loops.concludeQuestion(title)}
      closeLabel={messages.close}
      size="sm"
      footer={
        <>
          <Button ref={cancel} variant="ghost" className="ml-auto" onClick={onClose}>
            {messages.loops.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={concluding || running || unknown}
            onClick={() => {
              actions.setStatus('done', onClose);
            }}
          >
            {concluding ? messages.loops.concluding : messages.loops.concludeConfirm}
          </Button>
        </>
      }
    >
      <ConcludeNotes openItems={openItems} running={running} actions={actions}>
        {children}
      </ConcludeNotes>
    </Dialog>
  );
}
