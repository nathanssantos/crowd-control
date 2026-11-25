import { messages } from '../messages.ts';
import type { Guide } from './types.ts';

const text = messages.guides;

export const addAProject: Guide = {
  id: 'add-a-project',
  ...text.addAProject.summary,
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
      id: 'browse-folders',
      target: 'project-browser',
      ...text.addAProject.browse,
      advance: 'next',
    },
    {
      id: 'name-project',
      target: 'project-name',
      placement: 'top',
      ...text.addAProject.name,
      advance: 'next',
    },
    {
      id: 'confirm-folder',
      target: 'project-confirm',
      placement: 'top',
      ...text.firstSteps.confirmFolder,
      advance: { signal: 'project-added' },
    },
  ],
};
