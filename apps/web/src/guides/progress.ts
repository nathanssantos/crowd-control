const COMPLETED_KEY = 'crowd-control:guides-completed';
const FIRST_RUN_KEY = 'crowd-control:first-steps-dismissed';
const DISMISSED = '1';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function readCompletedGuides(): string[] {
  try {
    const stored: unknown = JSON.parse(read(COMPLETED_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberCompletedGuides(guideIds: string[]): void {
  write(COMPLETED_KEY, JSON.stringify(guideIds));
}

export function firstStepsDismissed(): boolean {
  return read(FIRST_RUN_KEY) === DISMISSED;
}

export function dismissFirstSteps(): void {
  write(FIRST_RUN_KEY, DISMISSED);
}
