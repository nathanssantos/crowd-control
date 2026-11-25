import { AccountsDialog } from '../accounts/AccountsDialog.tsx';
import { ConversationHistoryDialog } from '../history/ConversationHistoryDialog.tsx';
import { AddProjectDialog } from '../projects/AddProjectDialog.tsx';
import { RemoveProjectDialog } from '../projects/RemoveProjectDialog.tsx';
import { RequestDialog } from '../requests/RequestDialog.tsx';
import type { ShellDialogsProps } from './shellDialog.ts';

export function ShellDialogs({ dialog, onClose, onAddProject }: ShellDialogsProps) {
  switch (dialog.kind) {
    case 'request':
      return (
        <RequestDialog
          onClose={onClose}
          onAddProject={onAddProject}
          {...(dialog.draft === undefined ? {} : { draft: dialog.draft })}
        />
      );
    case 'add-project':
      return <AddProjectDialog onClose={onClose} />;
    case 'accounts':
      return (
        <AccountsDialog
          onClose={onClose}
          {...(dialog.signInTo === undefined ? {} : { signInTo: dialog.signInTo })}
        />
      );
    case 'history':
      return <ConversationHistoryDialog projectId={dialog.projectId} onClose={onClose} />;
    case 'remove-project':
      return <RemoveProjectDialog projectId={dialog.projectId} onClose={onClose} />;
  }
}
