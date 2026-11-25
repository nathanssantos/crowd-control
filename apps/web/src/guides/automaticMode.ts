import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides.automaticMode;

export const automaticMode: Guide = {
  id: 'automatic-mode',
  ...text.summary,
  steps: [
    {
      id: 'open-settings',
      target: 'settings',
      ...text.openSettings,
      advance: { signal: 'settings-opened' },
    },
    {
      id: 'choose-mode',
      target: 'default-mode',
      optional: true,
      ...text.chooseMode,
      advance: { signal: 'default-mode-changed' },
    },
    {
      id: 'blocked',
      target: 'attention-section',
      route: 'home',
      prepare: 'close-settings',
      ...text.blocked,
      advance: 'next',
    },
  ],
};
