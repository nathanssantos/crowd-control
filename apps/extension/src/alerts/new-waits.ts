import { waitingTerminals, type WaitingTerminal, type WorkspaceState } from '@crowd-control/core';
import { lookUp, TEXTS, type Warner } from '../views/labels.ts';
import { placeOfSession } from '../views/places.ts';

export function waitsThatStarted(
  before: Pick<WorkspaceState, 'terminals'>,
  after: Pick<WorkspaceState, 'terminals'>,
): WaitingTerminal[] {
  return waitingTerminals(after).filter(
    (session) => before.terminals[session.id]?.waiting?.since !== session.waiting.since,
  );
}

export interface WaitsToAnnounce {
  announce: WaitingTerminal[];
  silenced: number;
}

export function waitsToAnnounce(
  before: Pick<WorkspaceState, 'terminals'> | null,
  after: Pick<WorkspaceState, 'terminals' | 'settings'> | null,
): WaitsToAnnounce {
  if (before === null || after === null) return { announce: [], silenced: 0 };
  const started = waitsThatStarted(before, after);
  return after.settings.alertsEnabled
    ? { announce: started, silenced: 0 }
    : { announce: [], silenced: started.length };
}

export function alertKey(session: WaitingTerminal): string {
  return `${session.id}@${session.waiting.since}`;
}

const NOTICE_VERBS = {
  question: 'pergunta no terminal',
  permission: 'pede permissão no terminal',
  other: 'espera você no terminal',
} as const;

export const GO_TO_TERMINAL = 'Ir para o terminal';

export function noticeOf(options: {
  session: WaitingTerminal;
  workspace: Pick<WorkspaceState, 'projects'>;
  log: Warner;
}): string {
  const { session, workspace, log } = options;
  const place = placeOfSession(session, workspace);
  const verb = lookUp({
    labels: NOTICE_VERBS,
    value: session.waiting.kind,
    fallback: NOTICE_VERBS.other,
    log,
  });
  return `${place.name}: ${session.title ?? TEXTS.untitledSession} ${verb}.`;
}
