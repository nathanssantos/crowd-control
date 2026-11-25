export type FlowPresentation = 'graph' | 'list';

const STORAGE_KEY = 'crowd-control:flow-presentation';

export function isFlowPresentation(value: unknown): value is FlowPresentation {
  return value === 'graph' || value === 'list';
}

export function readFlowPresentation(): FlowPresentation {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isFlowPresentation(stored) ? stored : 'graph';
  } catch {
    return 'graph';
  }
}

export function rememberFlowPresentation(presentation: FlowPresentation): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, presentation);
  } catch {
    return;
  }
}
