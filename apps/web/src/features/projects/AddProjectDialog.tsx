import { Button, Dialog, TextField } from '@crowd-control/ui';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { folderNameOf } from './breadcrumb.ts';
import { FolderBrowser } from './FolderBrowser.tsx';
import { useFolderListing } from './useFolderListing.ts';

export interface AddProjectDialogProps {
  onClose: () => void;
}

export function AddProjectDialog({ onClose }: AddProjectDialogProps) {
  const client = useApiClient();
  const [name, setName] = useState('');
  const registrationInFlight = useRef(false);

  const browser = useFolderListing();

  const registration = useMutation({
    mutationFn: (folderPath: string) => {
      const typedName = name.trim();
      return client.registerProject({
        path: folderPath,
        ...(typedName === '' ? {} : { name: typedName }),
      });
    },
    onSuccess: () => {
      onClose();
      signalGuide('project-added');
    },
    onSettled: () => {
      registrationInFlight.current = false;
    },
  });

  useEffect(() => {
    signalGuide('project-dialog-opened');
  }, []);

  const register = (folderPath: string) => {
    if (registrationInFlight.current) return;
    registrationInFlight.current = true;
    registration.mutate(folderPath);
  };

  const folder = browser.listing.data;
  const footer =
    folder === undefined
      ? {}
      : {
          footer: (
            <span data-tour="project-confirm" className="inline-flex">
              <Button
                variant="primary"
                disabled={registration.isPending}
                onClick={() => {
                  register(folder.path);
                }}
              >
                {registration.isPending
                  ? messages.addProject.submitting
                  : messages.addProject.submit}
              </Button>
            </span>
          ),
        };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={messages.addProject.title}
      description={messages.addProject.description}
      closeLabel={messages.close}
      {...footer}
    >
      <div className="flex flex-col gap-4">
        <FolderBrowser {...browser} />
        {folder === undefined ? null : (
          <div data-tour="project-name">
            <TextField
              label={messages.addProject.nameLabel}
              hint={messages.addProject.nameHint}
              placeholder={folderNameOf(folder.path)}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </div>
        )}
        {registration.isError ? (
          <FailureNotice summary={messages.addProject.failed} error={registration.error} />
        ) : null}
      </div>
    </Dialog>
  );
}
