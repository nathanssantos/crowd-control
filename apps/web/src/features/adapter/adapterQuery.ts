export function adapterQueryKey(projectId: string): string[] {
  return ['adapter', projectId];
}

export function adapterPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/adapter`;
}
