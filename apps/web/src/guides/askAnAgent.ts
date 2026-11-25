import { messages } from '../messages.ts';
import { ASK_AN_AGENT_GUIDE_ID } from './guideIds.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const askAnAgent: Guide = {
  id: ASK_AN_AGENT_GUIDE_ID,
  ...text.askAnAgent.summary,
  steps: [
    {
      id: 'open-request-dialog',
      target: 'new-request',
      ...text.askAnAgent.openDialog,
      advance: { signal: 'request-dialog-opened' },
    },
    {
      id: 'write-request',
      target: 'request-text',
      ...text.askAnAgent.write,
      advance: { signal: 'request-text-entered' },
    },
    {
      id: 'attach-print',
      target: 'request-attach',
      placement: 'top',
      optional: true,
      ...text.askAnAgent.attach,
      advance: { signal: 'attachment-added' },
    },
    {
      id: 'choose-destination',
      target: 'request-destination',
      placement: 'top',
      ...text.askAnAgent.destination,
      advance: 'next',
    },
    {
      id: 'send-request',
      target: 'request-send',
      placement: 'top',
      ...text.askAnAgent.send,
      advance: { signal: 'request-sent' },
    },
    { id: 'follow', target: 'conversation', ...text.askAnAgent.follow, advance: 'next' },
  ],
};
