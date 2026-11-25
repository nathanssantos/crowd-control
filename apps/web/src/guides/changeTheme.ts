import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const changeTheme: Guide = {
  id: 'change-theme',
  ...text.theme.summary,
  steps: [{ id: 'theme-toggle', target: 'theme-toggle', ...text.theme.tip, advance: 'next' }],
};
