import type { Worktree } from '@crowd-control/protocol';

export function worktreeName(worktree: Pick<Worktree, 'branch' | 'path'>): string {
  return worktree.branch ?? worktree.path.split('/').at(-1) ?? worktree.path;
}

export function worktreesQueryKey(projectId: string): string[] {
  return ['worktrees', projectId];
}
