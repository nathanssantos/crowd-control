import { messages } from '../messages.ts';
import { ASK_AN_AGENT_GUIDE_ID } from './guideIds.ts';
import type { Guide } from './types.ts';

const text = messages.guides.entryGuide;

export const entryGuide: Guide = {
  id: 'entry-guide',
  ...text.summary,
  steps: [
    { id: 'welcome', target: null, ...text.welcome, advance: 'next' },
    { id: 'desktop-app', target: null, ...text.desktopApp, advance: 'next' },
    {
      id: 'no-project',
      target: 'add-project',
      prepare: 'open-sidebar',
      placement: 'right',
      when: 'no-project',
      ...text.noProject,
      advance: { signal: 'project-added' },
    },
    {
      id: 'open-setup',
      target: 'project-menu',
      prepare: 'open-sidebar',
      when: 'has-project',
      ...text.openSetup,
      advance: { signal: 'setup-opened' },
    },
    { id: 'check', target: 'setup-check', when: 'has-project', ...text.check, advance: 'next' },
    { id: 'policy', target: 'setup-policy', when: 'has-project', ...text.policy, advance: 'next' },
    {
      id: 'adapter',
      target: 'setup-adapter',
      when: 'has-project',
      ...text.adapter,
      advance: 'next',
    },
    {
      id: 'accounts',
      target: 'account-in-use',
      prepare: 'open-sidebar',
      optional: true,
      ...text.accounts,
      advance: 'next',
    },
    {
      id: 'ask',
      target: 'new-request',
      prepare: 'close-sidebar',
      offerGuide: ASK_AN_AGENT_GUIDE_ID,
      ...text.ask,
      advance: 'next',
    },
    {
      id: 'waits',
      target: 'waiting-button',
      prepare: 'close-sidebar',
      ...text.waits,
      advance: 'next',
    },
    { id: 'help', target: 'help', prepare: 'close-sidebar', ...text.help, advance: 'next' },
  ],
};
