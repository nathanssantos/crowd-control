import { execFile } from 'node:child_process';

export const ALERT_TITLE = 'Crowd Control';

const ALERT_SOUND = '/System/Library/Sounds/Glass.aiff';
const NOTIFICATION_SCRIPT = [
  '-e',
  'on run argv',
  '-e',
  'display notification (item 1 of argv) with title (item 2 of argv)',
  '-e',
  'end run',
];

export type AlertReason = 'source' | 'terminal' | 'accounts_exhausted' | 'test';

export interface Alert {
  title: string;
  body: string;
}

export interface Alerter {
  alert: (alert: Alert) => void;
}

const REASON_TEXT: Record<AlertReason, string> = {
  source: 'há pendência nova nas suas revisões, cards ou loops',
  terminal: 'uma sessão do terminal espera você',
  accounts_exhausted: 'todas as contas chegaram ao limite',
  test: 'este é um aviso de teste',
};

export function alertFor(projectName: string, reason: AlertReason): Alert {
  return { title: ALERT_TITLE, body: `${projectName}: ${REASON_TEXT[reason]}.` };
}

export const silentAlerter: Alerter = { alert: () => undefined };

export function createSystemAlerter(platform: NodeJS.Platform = process.platform): Alerter {
  if (platform !== 'darwin') return silentAlerter;
  const ignoreFailure = () => undefined;
  return {
    alert({ title, body }) {
      execFile('/usr/bin/osascript', [...NOTIFICATION_SCRIPT, body, title], ignoreFailure);
      execFile('/usr/bin/afplay', [ALERT_SOUND], ignoreFailure);
    },
  };
}
