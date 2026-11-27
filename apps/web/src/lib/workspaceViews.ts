import type { ProjectView, WorkspaceState } from '@crowd-control/core';

export function projectsInOrder(workspace: Pick<WorkspaceState, 'projects'>): ProjectView[] {
  return Object.values(workspace.projects).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
