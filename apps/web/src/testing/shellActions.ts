import { vi } from 'vitest';
import type { ShellActions } from '../features/shell/shellActions.ts';

export function shellActionsOfTheTest(): ShellActions {
  return {
    openRequestDialog: vi.fn<ShellActions['openRequestDialog']>(),
    openAddProject: vi.fn<() => void>(),
    openAccounts: vi.fn<ShellActions['openAccounts']>(),
    openHistory: vi.fn<(projectId: string) => void>(),
    openRemoveProject: vi.fn<(projectId: string) => void>(),
  };
}
