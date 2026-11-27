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

export function byLabel(a: ViewNode, b: ViewNode): number {
  return a.label.localeCompare(b.label, LOCALE);
}
