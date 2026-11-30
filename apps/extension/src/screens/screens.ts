import { FACE_FOLDER_PARAMETER } from '@crowd-control/protocol';

export type Screen =
  | { kind: 'loops'; projectId: string }
  | { kind: 'loop'; projectId: string; scope: string }
  | { kind: 'project_setup'; projectId: string }
  | { kind: 'adapter'; projectId: string }
  | { kind: 'machine' }
  | { kind: 'accounts' }
  | { kind: 'settings' }
  | { kind: 'observation' }
  | { kind: 'assistant' };

export type Theme = 'dark' | 'light';

const LIGHT_COLOR_KINDS: ReadonlySet<number> = new Set([1, 4]);
const OPEN_TERMINAL_MESSAGE_TYPE = 'crowd-control:open-terminal';
const SHOW_TERMINAL_MESSAGE_TYPE = 'crowd-control:show-terminal';
const TERMINAL_ID = /^[\w-]{1,100}$/u;

function projectPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

export function screenPath(screen: Screen): string {
  switch (screen.kind) {
    case 'loops':
      return `${projectPath(screen.projectId)}/loops`;
    case 'loop':
      return `${projectPath(screen.projectId)}/loops/${encodeURIComponent(screen.scope)}`;
    case 'project_setup':
      return `${projectPath(screen.projectId)}/setup`;
    case 'adapter':
      return `${projectPath(screen.projectId)}/adapter`;
    case 'machine':
      return '/setup';
    case 'accounts':
      return '/accounts';
    case 'settings':
      return '/settings';
    case 'observation':
      return '/observation';
    case 'assistant':
      return '/assistant';
  }
}

export function screenTitle(screen: Screen, projectName: string | null): string {
  const of = (base: string) => (projectName === null ? base : `${base}: ${projectName}`);
  switch (screen.kind) {
    case 'loops':
      return of('Loops');
    case 'loop':
      return of(`Loop ${screen.scope}`);
    case 'project_setup':
      return of('Configuração do projeto');
    case 'adapter':
      return of('Adaptador');
    case 'machine':
      return 'Configuração da máquina';
    case 'accounts':
      return 'Contas do Claude';
    case 'settings':
      return 'Ajustes';
    case 'observation':
      return 'Sessões do terminal';
    case 'assistant':
      return 'Assistente';
  }
}

export function themeOfColorKind(kind: number): Theme {
  return LIGHT_COLOR_KINDS.has(kind) ? 'light' : 'dark';
}

export function embeddedUrl(options: {
  origin: string;
  screen: Screen;
  theme: Theme;
  token: string;
  faceFolder?: string | null;
}): string {
  const query = new URLSearchParams({ theme: options.theme });
  if (options.faceFolder !== undefined && options.faceFolder !== null) {
    query.set(FACE_FOLDER_PARAMETER, options.faceFolder);
  }
  const fragment = new URLSearchParams({ token: options.token });
  return `${options.origin}${screenPath(options.screen)}?${query.toString()}#${fragment.toString()}`;
}

export interface RelayedMessage {
  origin: unknown;
  data: unknown;
}

export interface TerminalRequest {
  kind: 'open' | 'show';
  terminalId: string;
}

export function terminalRequestOf(message: unknown, serviceOrigin: string): TerminalRequest | null {
  if (typeof message !== 'object' || message === null) return null;
  const { origin, data } = message as RelayedMessage;
  if (origin !== serviceOrigin || typeof data !== 'object' || data === null) return null;
  const { type, terminalId } = data as { type?: unknown; terminalId?: unknown };
  if (typeof terminalId !== 'string' || !TERMINAL_ID.test(terminalId)) return null;
  if (type === OPEN_TERMINAL_MESSAGE_TYPE) return { kind: 'open', terminalId };
  if (type === SHOW_TERMINAL_MESSAGE_TYPE) return { kind: 'show', terminalId };
  return null;
}

export function terminalAskedBy(message: unknown, serviceOrigin: string): string | null {
  const request = terminalRequestOf(message, serviceOrigin);
  return request?.kind === 'open' ? request.terminalId : null;
}

function escapedAttribute(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

const EMBEDDER_PARAMETER = 'embedder';

function scriptValue(value: string): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function webviewHtml(options: {
  origin: string;
  frameUrl: string;
  nonce: string;
  title: string;
  theme: Theme;
}): string {
  const { origin, frameUrl, nonce, title, theme } = options;
  const policy = [
    "default-src 'none'",
    `frame-src ${origin}`,
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
  ].join('; ');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>${escapedAttribute(title)}</title>
<style nonce="${nonce}">html,body,iframe{margin:0;padding:0;border:0;width:100%;height:100%;overflow:hidden;background:transparent}iframe{color-scheme:${theme}}</style>
</head>
<body>
<iframe id="screen" title="${escapedAttribute(title)}"></iframe>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const serviceOrigin = ${scriptValue(origin)};
const frameUrl = new URL(${scriptValue(frameUrl)});
frameUrl.searchParams.set(${scriptValue(EMBEDDER_PARAMETER)}, window.location.origin);
document.getElementById('screen').src = frameUrl.toString();
window.addEventListener('message', (event) => {
  if (event.origin !== serviceOrigin) return;
  vscode.postMessage({ origin: event.origin, data: event.data });
});
</script>
</body>
</html>`;
}
