import { holdersOf, type HeavyWorkView, type WorkspaceState } from '@crowd-control/core';
import { messages } from '../../messages.ts';

export function holderNames(
  workspace: Pick<WorkspaceState, 'heavyWork' | 'projects'>,
  waiting: Pick<HeavyWorkView, 'toolUseId' | 'resources'>,
): string {
  return holdersOf(workspace, waiting)
    .map((work) =>
      messages.fleet.heavyHolder(
        work.label,
        workspace.projects[work.projectId]?.name ?? work.projectId,
      ),
    )
    .join(', ');
}
