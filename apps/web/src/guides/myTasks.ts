import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides.myTasks;

export const myTasks: Guide = {
  id: 'my-tasks',
  ...text.summary,
  steps: [
    {
      id: 'open',
      target: 'nav-work',
      prepare: 'open-sidebar',
      ...text.open,
      advance: { signal: 'work-opened' },
    },
    {
      id: 'collect',
      target: 'work-refresh',
      ...text.collect,
      advance: 'next',
    },
    {
      id: 'present',
      target: 'work-presentation',
      ...text.present,
      advance: 'next',
    },
    {
      id: 'move',
      target: 'work-items',
      ...text.move,
      optional: true,
      advance: 'next',
    },
    {
      id: 'measure',
      target: 'work-measure',
      ...text.measure,
      optional: true,
      advance: 'next',
    },
  ],
};
