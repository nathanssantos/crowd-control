import { createContext, useContext } from 'react';

export interface RequestDraft {
  projectId: string;
  text: string;
  inNewSession?: boolean;
}

export interface ShellActions {
  openRequestDialog: (draft?: RequestDraft) => void;
  openAddProject: () => void;
  openAccounts: (signInTo?: string) => void;
  openHistory: (projectId: string) => void;
  openRemoveProject: (projectId: string) => void;
}

export const ShellActionsContext = createContext<ShellActions | null>(null);

export function useShellActions(): ShellActions {
  const actions = useContext(ShellActionsContext);
  if (!actions) throw new Error('AppShell is missing above this component');
  return actions;
}
