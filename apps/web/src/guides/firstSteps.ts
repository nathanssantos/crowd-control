import { messages } from '../messages.ts';
import { FIRST_STEPS_GUIDE_ID } from './guideIds.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const firstSteps: Guide = {
  id: FIRST_STEPS_GUIDE_ID,
  ...text.firstSteps.summary,
  steps: [
    {
      id: 'open-project-dialog',
      target: 'add-project',
      prepare: 'open-sidebar',
      placement: 'right',
      ...text.firstSteps.openProjectDialog,
      advance: { signal: 'project-dialog-opened' },
    },
    {
      id: 'choose-folder',
      target: 'project-browser',
      ...text.firstSteps.chooseFolder,
      advance: 'next',
    },
    {
      id: 'confirm-folder',
      target: 'project-confirm',
      placement: 'top',
      ...text.firstSteps.confirmFolder,
      advance: { signal: 'project-added' },
    },
    {
      id: 'open-request-dialog',
      target: 'new-request',
      ...text.firstSteps.openRequestDialog,
      advance: { signal: 'request-dialog-opened' },
    },
    {
      id: 'write-request',
      target: 'request-text',
      ...text.firstSteps.writeRequest,
      advance: { signal: 'request-text-entered' },
    },
    {
      id: 'send-request',
      target: 'request-send',
      placement: 'top',
      ...text.firstSteps.sendRequest,
      advance: { signal: 'request-sent' },
    },
    { id: 'done', target: 'conversation', ...text.firstSteps.done, advance: 'next' },
  ],
};
