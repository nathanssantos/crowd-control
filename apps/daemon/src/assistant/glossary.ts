import { basename } from 'node:path';
import type { WorkspaceState } from '@crowd-control/core';

export const DEVELOPMENT_TERMS = [
  'merge',
  'deploy',
  'loop',
  'pull request',
  'commit',
  'branch',
  'rebase',
  'review',
  'build',
  'pipeline',
  'release',
  'hotfix',
] as const;

export function generalGlossary(workspace: WorkspaceState): string[] {
  return [
    ...new Set([
      ...Object.values(workspace.projects).map((each) => each.name),
      ...DEVELOPMENT_TERMS,
    ]),
  ];
}

export function dictationGlossary(workspace: WorkspaceState, sessionId: string): string[] {
  const session = workspace.terminals[sessionId];
  const project =
    session?.projectId === null || session?.projectId === undefined
      ? undefined
      : workspace.projects[session.projectId];
  const terms = [
    project?.name,
    session?.directory === undefined ? undefined : basename(session.directory),
    session?.title ?? undefined,
    ...Object.values(workspace.projects).map((each) => each.name),
    ...DEVELOPMENT_TERMS,
  ];
  return [
    ...new Set(terms.filter((term): term is string => term !== undefined && term.trim() !== '')),
  ];
}
