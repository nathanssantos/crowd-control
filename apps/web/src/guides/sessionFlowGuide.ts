import { messages } from '../messages.ts';
import { ASK_AN_AGENT_GUIDE_ID } from './guideIds.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const sessionFlowGuide: Guide = {
  id: 'session-flow',
  ...text.sessionFlow.summary,
  steps: [
    {
      id: 'no-session',
      target: null,
      when: 'no-session',
      offerGuide: ASK_AN_AGENT_GUIDE_ID,
      ...text.followTheWork.noSession,
      advance: 'next',
    },
    {
      id: 'open-tab',
      target: 'tab-flow',
      route: 'session',
      when: 'has-session',
      optional: true,
      ...text.sessionFlow.openTab,
      advance: { signal: 'session-flow-opened' },
    },
    {
      id: 'read',
      target: 'session-flow',
      route: 'session',
      when: 'has-session',
      ...text.sessionFlow.read,
      advance: 'next',
    },
    {
      id: 'pick',
      target: 'session-flow',
      route: 'session',
      when: 'has-session',
      ...text.sessionFlow.pick,
      advance: 'next',
    },
  ],
};
