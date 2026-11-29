import type { Screen } from '../screens/screens.ts';

export type NodeAction =
  | { kind: 'open_url'; url: string }
  | { kind: 'go_to_terminal'; terminalId: string }
  | { kind: 'open_screen'; screen: Screen };

export type NodeRole = 'pending' | 'dismissed_pending' | 'waiting_session' | 'dismissed_group';

export interface ViewNode {
  id: string;
  label: string;
  description: string;
  tooltip: string;
  accessibleLabel: string;
  icon: string;
  children: ViewNode[];
  role?: NodeRole;
  action?: NodeAction;
  speakTo?: string;
  assistantTarget?: { sessionId: string; directory: string };
  waitingKey?: string;
  collapsed?: boolean;
}

export interface Clock {
  now: Date;
  timeZone?: string;
}

const LOCALE = 'pt-BR';

export function clockTime(iso: string, clock: Clock): string {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat(LOCALE, {
    timeZone: clock.timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
  if (dayOf(at, clock) === dayOf(clock.now, clock)) return time;
  const day = new Intl.DateTimeFormat(LOCALE, {
    timeZone: clock.timeZone,
    day: '2-digit',
    month: '2-digit',
  }).format(at);
  return `${day} ${time}`;
}

export function fullTime(iso: string, clock: Clock): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: clock.timeZone,
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(iso));
}

function dayOf(at: Date, clock: Clock): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: clock.timeZone, dateStyle: 'short' }).format(
    at,
  );
}

const SPEAKABLE = 'speakable';
const RECORDING = 'recording';
const ASSISTANT_TARGET = 'assistant_target';

function insideAny(directory: string, folders: readonly string[]): boolean {
  return folders.some((folder) => directory === folder || directory.startsWith(`${folder}/`));
}

export function contextValueOf(
  node: ViewNode,
  options: { recordingSessionId: string | null; windowFolders?: readonly string[] },
): string | undefined {
  const { recordingSessionId, windowFolders = [] } = options;
  const marks = [
    ...(node.assistantTarget !== undefined &&
    insideAny(node.assistantTarget.directory, windowFolders)
      ? [ASSISTANT_TARGET]
      : []),
    ...(node.role ? [node.role] : []),
    ...(node.speakTo === undefined ? [] : [SPEAKABLE]),
    ...(node.speakTo !== undefined && node.speakTo === recordingSessionId ? [RECORDING] : []),
  ];
  return marks.length === 0 ? undefined : marks.join(' ');
}

export function byLabel(a: ViewNode, b: ViewNode): number {
  return a.label.localeCompare(b.label, LOCALE);
}
