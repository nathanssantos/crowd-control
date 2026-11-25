import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const answerAnAgent: Guide = {
  id: 'answer-an-agent',
  ...text.answerAnAgent.summary,
  steps: [
    {
      id: 'where-it-appears',
      target: 'attention-section',
      route: 'home',
      when: 'no-attention',
      ...text.answerAnAgent.nothingWaiting,
      advance: 'next',
    },
    {
      id: 'attention-section',
      target: 'attention-section',
      route: 'home',
      when: 'has-attention',
      ...text.answerAnAgent.section,
      advance: 'next',
    },
    {
      id: 'attention-card',
      target: 'attention-card',
      route: 'home',
      when: 'has-attention',
      optional: true,
      ...text.answerAnAgent.card,
      advance: { signal: 'attention-resolved' },
    },
  ],
};
