export function setupPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/setup`;
}
