import { messages } from '../messages.ts';
import { ASK_AN_AGENT_GUIDE_ID } from './guideIds.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const changePermissionMode: Guide = {
  id: 'change-permission-mode',
  ...text.permissionMode.summary,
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
      id: 'permission-mode',
      target: 'permission-mode',
      route: 'session',
      prepare: 'open-session-options',
      when: 'has-session',
      ...text.permissionMode.tip,
      advance: 'next',
    },
  ],
};
