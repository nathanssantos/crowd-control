import { usePanelStore } from '../../panelContext.ts';
import { accountLabel } from './accountWords.ts';

export function useSessionAccountName(accountId: string | null): string | null {
  return usePanelStore((state) => {
    const { accounts } = state.workspace;
    if (accountId === null || Object.keys(accounts).length < 2) return null;
    return accountLabel(accounts[accountId]);
  });
}
