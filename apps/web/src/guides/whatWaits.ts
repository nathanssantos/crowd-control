import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides.whatWaits;

export const whatWaits: Guide = {
  id: 'what-waits',
  ...text.summary,
  steps: [
    {
      id: 'header',
      target: 'waiting-button',
      optional: true,
      ...text.header,
      advance: 'next',
    },
    {
      id: 'list',
      target: 'attention-section',
      route: 'home',
      ...text.list,
      advance: 'next',
    },
    {
      id: 'ask',
      target: 'attention-section',
      route: 'home',
      ...text.ask,
      advance: 'next',
    },
  ],
};
