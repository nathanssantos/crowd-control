import { execFile } from 'node:child_process';
import type { AttentionItem } from '@crowd-control/protocol';

export const ALERT_TITLE = 'Crowd Control';
export const MINIMUM_TURN_TO_ALERT_MS = 1000 * 15; // 15 s

const ALERT_SOUND = '/System/Library/Sounds/Glass.aiff';
const NOTIFICATION_SCRIPT = [
  '-e',
  'on run argv',
  '-e',
  'display notification (item 1 of argv) with title (item 2 of argv)',
  '-e',
  'end run',
];

export type AlertReason =
  | 'permission'
  | 'question'
  | 'auto_denied'
  | 'finished'
  | 'failed'
  | 'accounts_exhausted'
  | 'source'
  | 'terminal'
  | 'test';

export interface Alert {
  title: string;
  body: string;
}

export interface Alerter {
  alert: (alert: Alert) => void;
}

const REASON_TEXT: Record<AlertReason, string> = {
  permission: 'o agente pede uma permissão',
  question: 'o agente fez uma pergunta',
  auto_denied: 'o modo automático barrou uma ação e o agente pede autorização',
  finished: 'o agente terminou e espera você',
  failed: 'o agente parou com erro',
  accounts_exhausted: 'todas as contas chegaram ao limite e o agente parou',
  source: 'há pendência nova nas suas revisões, cards ou loops',
  terminal: 'uma sessão do terminal espera você',
  test: 'este é um aviso de teste',
};

export function alertFor(projectName: string, reason: AlertReason): Alert {
  return { title: ALERT_TITLE, body: `${projectName}: ${REASON_TEXT[reason]}.` };
}

export function reasonOfAttention(item: Pick<AttentionItem, 'kind' | 'origin'>): AlertReason {
  if (item.origin === 'auto_denied') return 'auto_denied';
  return item.kind === 'question' ? 'question' : 'permission';
}

export const silentAlerter: Alerter = { alert: () => undefined };

export function createSystemAlerter(platform: NodeJS.Platform = process.platform): Alerter {
  if (platform !== 'darwin') return silentAlerter;
  const ignoreFailure = () => undefined;
  return {
    alert({ title, body }) {
      execFile('osascript', [...NOTIFICATION_SCRIPT, body, title], ignoreFailure);
      execFile('afplay', [ALERT_SOUND], ignoreFailure);
    },
  };
}
