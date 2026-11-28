export const MACHINE_PATH = '/setup';
export const ACCOUNTS_PATH = '/accounts';
export const SETTINGS_PATH = '/settings';
export const OBSERVATION_PATH = '/observation';
export const ASSISTANT_PATH = '/assistant';

export function setupPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/setup`;
}
