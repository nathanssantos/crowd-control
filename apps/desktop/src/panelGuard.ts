export type LinkDecision = 'panel' | 'browser' | 'blocked';

const OUTSIDE_SCHEMES: ReadonlySet<string> = new Set(['http:', 'https:']);
const INTERNAL_SCHEMES: ReadonlySet<string> = new Set(['data:', 'blob:', 'devtools:']);
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
  'clipboard-sanitized-write',
  'notifications',
]);

function originOf(address: string): string | null {
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
}

export function decideLink(address: string, panelOrigin: string): LinkDecision {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return 'blocked';
  }
  if (url.origin === panelOrigin) return 'panel';
  return OUTSIDE_SCHEMES.has(url.protocol) ? 'browser' : 'blocked';
}

export function mayLoad(address: string, panelOrigin: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (INTERNAL_SCHEMES.has(url.protocol)) return true;
  return url.origin === panelOrigin || url.origin === panelOrigin.replace('http:', 'ws:');
}

export function mayUse(permission: string, requester: string, panelOrigin: string): boolean {
  return originOf(requester) === panelOrigin && ALLOWED_PERMISSIONS.has(permission);
}

export const HARDENED_WEB_PREFERENCES = {
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  navigateOnDragDrop: false,
  spellcheck: false,
} as const;
