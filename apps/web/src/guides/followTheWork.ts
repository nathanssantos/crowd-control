import { messages } from '../messages.ts';
import { ASK_AN_AGENT_GUIDE_ID } from './guideIds.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const followTheWork: Guide = {
  id: 'follow-the-work',
  ...text.followTheWork.summary,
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
      id: 'conversation',
      target: 'conversation',
      route: 'session',
      when: 'has-session',
      ...text.followTheWork.conversation,
      advance: 'next',
    },
    {
      id: 'steps-tab',
      target: 'tab-steps',
      route: 'session',
      prepare: 'open-session-panel',
      when: 'has-session',
      ...text.followTheWork.steps,
      advance: 'next',
    },
    {
      id: 'agents-tab',
      target: 'tab-agents',
      route: 'session',
      prepare: 'open-session-panel',
      when: 'has-session',
      ...text.followTheWork.agents,
      advance: { signal: 'tab-changed:agents' },
    },
    {
      id: 'deliverables-tab',
      target: 'tab-deliverables',
      route: 'session',
      prepare: 'open-session-panel',
      when: 'has-session',
      ...text.followTheWork.deliverables,
      advance: { signal: 'tab-changed:deliverables' },
    },
  ],
};
