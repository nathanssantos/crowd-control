import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides.resumeConversation;

export const resumeConversation: Guide = {
  id: 'resume-conversation',
  ...text.summary,
  steps: [
    {
      id: 'no-project',
      target: null,
      when: 'no-project',
      ...text.noProject,
      advance: 'next',
    },
    {
      id: 'open-menu',
      target: 'project-menu',
      prepare: 'open-sidebar',
      when: 'has-project',
      ...text.openMenu,
      advance: { signal: 'history-dialog-opened' },
    },
    {
      id: 'choose',
      target: 'history-list',
      when: 'has-project',
      ...text.choose,
      advance: { signal: 'conversation-selected' },
    },
    {
      id: 'mode',
      target: 'history-mode',
      when: 'has-project',
      ...text.mode,
      advance: 'next',
    },
    {
      id: 'open',
      target: 'history-open',
      when: 'has-project',
      optional: true,
      ...text.open,
      advance: { signal: 'conversation-adopted' },
    },
  ],
};
