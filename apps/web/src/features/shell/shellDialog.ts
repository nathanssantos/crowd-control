import type { RequestDraft } from './shellActions.ts';

export type ShellDialog =
  | { kind: 'request'; draft?: RequestDraft }
  | { kind: 'add-project' }
  | { kind: 'accounts'; signInTo?: string }
  | { kind: 'history'; projectId: string }
  | { kind: 'remove-project'; projectId: string };

export interface ShellDialogsProps {
  dialog: ShellDialog;
  onClose: () => void;
  onAddProject: () => void;
}
