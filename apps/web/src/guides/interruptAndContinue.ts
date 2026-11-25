import { messages } from '../messages.ts';
import { ASK_AN_AGENT_GUIDE_ID } from './guideIds.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const interruptAndContinue: Guide = {
  id: 'interrupt-and-continue',
  ...text.interruptAndContinue.summary,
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
      id: 'interrupt',
      target: 'interrupt',
      route: 'session',
      when: 'has-session',
      ...text.interruptAndContinue.interrupt,
      advance: 'next',
    },
    {
      id: 'composer',
      target: 'composer',
      route: 'session',
      when: 'has-session',
      placement: 'top',
      ...text.interruptAndContinue.composer,
      advance: 'next',
    },
  ],
};
