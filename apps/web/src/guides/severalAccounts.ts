import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides.severalAccounts;

export const severalAccounts: Guide = {
  id: 'several-accounts',
  ...text.summary,
  steps: [
    {
      id: 'open-settings',
      target: 'settings',
      ...text.openSettings,
      advance: { signal: 'settings-opened' },
    },
    {
      id: 'open-accounts',
      target: 'accounts-open',
      ...text.openAccounts,
      advance: { signal: 'accounts-opened' },
    },
    {
      id: 'order',
      target: 'accounts-order',
      ...text.order,
      advance: 'next',
    },
    {
      id: 'add',
      target: 'accounts-add',
      placement: 'top',
      ...text.add,
      advance: 'next',
    },
    {
      id: 'switching',
      target: 'accounts-switching',
      placement: 'top',
      ...text.switching,
      advance: 'next',
    },
  ],
};
