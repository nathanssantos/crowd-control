import { describe, expect, it } from 'vitest';
import { silentLog, terminal, waitingFor, workspaceWith } from '../testing/workspaces.ts';
import { alertKey, noticeOf, waitsThatStarted, waitsToAnnounce } from './new-waits.ts';

const QUESTION = waitingFor({ since: '2026-11-27T12:06:00.000Z' });

describe('the waits that start', () => {
  it('are the sessions that start waiting, or wait again for something new', () => {
    const before = workspaceWith({
      terminals: [
        terminal({ id: 'calm' }),
        terminal({ id: 'same', waiting: QUESTION }),
        terminal({ id: 'again', waiting: QUESTION }),
      ],
    });
    const after = workspaceWith({
      terminals: [
        terminal({ id: 'calm', waiting: QUESTION }),
        terminal({ id: 'same', waiting: QUESTION }),
        terminal({ id: 'again', waiting: { ...QUESTION, since: '2026-11-27T12:09:00.000Z' } }),
        terminal({ id: 'new', waiting: QUESTION }),
      ],
    });
    expect(
      waitsThatStarted(before, after)
        .map((session) => session.id)
        .sort(),
    ).toEqual(['again', 'calm', 'new']);
  });

  it('are announced only with the alerts on, and never before the first state', () => {
    const before = workspaceWith({ terminals: [terminal()] });
    const after = workspaceWith({ terminals: [terminal({ waiting: QUESTION })] });
    expect(waitsToAnnounce(before, after).announce.map((session) => session.id)).toEqual(['t1']);
    const silent = { ...after, settings: { ...after.settings, alertsEnabled: false } };
    expect(waitsToAnnounce(before, silent)).toEqual({ announce: [], silenced: 1 });
    expect(waitsToAnnounce(null, after)).toEqual({ announce: [], silenced: 0 });
    expect(waitsToAnnounce(before, null)).toEqual({ announce: [], silenced: 0 });
  });

  it('have one key per session and per wait', () => {
    const [session] = waitsThatStarted(
      workspaceWith({}),
      workspaceWith({ terminals: [terminal({ waiting: QUESTION })] }),
    );
    expect(session && alertKey(session)).toBe('t1@2026-11-27T12:06:00.000Z');
  });
});

describe('the text of the alert', () => {
  const started = (overrides: Parameters<typeof terminal>[0]) =>
    waitsThatStarted(workspaceWith({}), workspaceWith({ terminals: [terminal(overrides)] }))[0]!;

  it('names the project, the session and what it waits for, never the command', () => {
    const workspace = workspaceWith({});
    expect(noticeOf({ session: started({ waiting: QUESTION }), workspace, log: silentLog })).toBe(
      'Loja: Corrige o total pergunta no terminal.',
    );
    expect(
      noticeOf({
        session: started({
          title: null,
          waiting: waitingFor({ kind: 'permission', text: 'rm -rf build', options: [] }),
        }),
        workspace,
        log: silentLog,
      }),
    ).toBe('Loja: Sessão sem título pede permissão no terminal.');
    expect(
      noticeOf({
        session: started({
          projectId: null,
          directory: '/tmp/rascunho',
          waiting: waitingFor({ kind: 'other' }),
        }),
        workspace,
        log: silentLog,
      }),
    ).toBe('rascunho: Corrige o total espera você no terminal.');
  });
});
