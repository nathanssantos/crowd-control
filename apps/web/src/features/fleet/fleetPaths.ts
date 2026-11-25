export function observationPath(): string {
  return '/observation';
}

export function worktreesPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/worktrees`;
}

export function sessionPath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}`;
}
