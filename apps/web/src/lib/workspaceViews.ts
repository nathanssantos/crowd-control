import type { WorkspaceState } from '@crowd-control/core';
import type { Project } from '@crowd-control/protocol';

export function projectsInOrder(workspace: Pick<WorkspaceState, 'projects'>): Project[] {
  return Object.values(workspace.projects).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
