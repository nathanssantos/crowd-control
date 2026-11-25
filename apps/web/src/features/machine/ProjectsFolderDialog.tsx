import { Button, Dialog } from '@crowd-control/ui';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { FolderBrowser } from '../projects/FolderBrowser.tsx';
import { useFolderListing } from '../projects/useFolderListing.ts';
import { useOnceAtATime } from '../setup/steps/useOnceAtATime.ts';

const words = messages.machine;

export interface ProjectsFolderDialogProps {
  onClose: () => void;
  onChosen: () => void;
}

export function ProjectsFolderDialog({ onClose, onChosen }: ProjectsFolderDialogProps) {
  const client = useApiClient();
  const browser = useFolderListing();
  const choosing = useOnceAtATime();
  const folder = browser.listing.data;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={words.projectsChooseTitle}
      description={words.projectsChooseDescription}
      closeLabel={messages.close}
      footer={
        <Button
          variant="primary"
          disabled={folder === undefined || choosing.busy}
          onClick={() => {
            if (folder === undefined) return;
            choosing.run(async () => {
              await client.chooseProjectsFolder(folder.path);
              onChosen();
            });
          }}
        >
          {choosing.busy ? words.projectsChoosing : words.projectsChoose}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <FolderBrowser {...browser} />
        {choosing.failure === null ? null : (
          <FailureNotice summary={words.projectsFailed} error={choosing.failure} />
        )}
      </div>
    </Dialog>
  );
}
