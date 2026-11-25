import { Button, Dialog } from '@crowd-control/ui';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';

export interface RemoveProjectDialogProps {
  projectId: string;
  onClose: () => void;
}

export function RemoveProjectDialog({ projectId, onClose }: RemoveProjectDialogProps) {
  const client = useApiClient();
  const projectName = usePanelStore((state) => state.workspace.projects[projectId]?.name);
  const requestInFlight = useRef(false);
  const removal = useMutation({
    mutationFn: () => client.removeProject(projectId),
    onSuccess: onClose,
    onError: () => {
      requestInFlight.current = false;
    },
  });

  const remove = () => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    removal.mutate();
  };

  if (projectName === undefined) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={messages.removeProject.title}
      description={messages.removeProject.description(projectName)}
      closeLabel={messages.close}
      size="sm"
      footer={
        <>
          <Button variant="ghost" className="ml-auto" onClick={onClose}>
            {messages.removeProject.cancel}
          </Button>
          <Button variant="danger" disabled={removal.isPending} onClick={remove}>
            {removal.isPending ? messages.removeProject.removing : messages.removeProject.confirm}
          </Button>
        </>
      }
    >
      {removal.isError ? (
        <FailureNotice summary={messages.removeProject.failed} error={removal.error} />
      ) : null}
    </Dialog>
  );
}
