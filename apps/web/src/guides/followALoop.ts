import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const followALoop: Guide = {
  id: 'follow-a-loop',
  ...text.followALoop.summary,
  steps: [
    {
      id: 'no-project',
      target: null,
      when: 'no-project',
      ...text.resumeConversation.noProject,
      advance: 'next',
    },
    {
      id: 'open-menu',
      target: 'project-menu',
      prepare: 'open-sidebar',
      when: 'has-project',
      ...text.followALoop.openMenu,
      advance: { signal: 'loops-opened' },
    },
    {
      id: 'list',
      target: 'loops-list',
      when: 'has-project',
      optional: true,
      ...text.followALoop.list,
      advance: { signal: 'loop-opened' },
    },
    {
      id: 'graph',
      target: 'loop-flow',
      when: 'has-project',
      ...text.followALoop.graph,
      advance: 'next',
    },
  ],
};
