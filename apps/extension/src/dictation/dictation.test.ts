import { describe, expect, it } from 'vitest';
import { terminal, workspaceWith } from '../testing/workspaces.ts';
import {
  type Recording,
  recordingOf,
  recordingStatus,
  sessionInTerminal,
  speakable,
} from './recording.ts';

describe('which session gets the microphone', () => {
  it('gives it to a session in a VS Code terminal, never to one outside', () => {
    expect(speakable(terminal({ termProgram: 'vscode' }))).toBe(true);
    expect(speakable(terminal())).toBe(true);
    expect(speakable(terminal({ termProgram: 'iTerm.app' }))).toBe(false);
  });

  it('finds the session of the focused terminal by the process chain, the latest first', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 'old', pid: 501, lastActivityAt: '2026-11-27T12:01:00.000Z' }),
        terminal({ id: 'recent', pid: 502, lastActivityAt: '2026-11-27T12:09:00.000Z' }),
        terminal({ id: 'elsewhere', pid: 601 }),
        terminal({ id: 'unknown' }),
      ],
    });
    const chains: Record<number, number[]> = { 501: [501, 40], 502: [502, 40], 601: [601, 50] };
    const chainOf = (pid: number) => chains[pid] ?? [];
    expect(sessionInTerminal({ terminalProcessId: 40, workspace, chainOf })?.id).toBe('recent');
    expect(sessionInTerminal({ terminalProcessId: 50, workspace, chainOf })?.id).toBe('elsewhere');
    expect(sessionInTerminal({ terminalProcessId: 70, workspace, chainOf })).toBeNull();
    expect(sessionInTerminal({ terminalProcessId: null, workspace, chainOf })).toBeNull();
    expect(sessionInTerminal({ terminalProcessId: 40, workspace: null, chainOf })).toBeNull();
  });
});

describe('while recording', () => {
  const NOW = new Date('2026-11-28T12:00:00.000Z');
  const workspace = workspaceWith({ terminals: [terminal()] });
  const recording: Recording<string> = recordingOf({
    terminal: 'terminal-1',
    session: terminal(),
    workspace,
    now: NOW,
  });

  it('names the session and its project in the status bar, and says a click stops', () => {
    expect(recording).toEqual({
      terminal: 'terminal-1',
      sessionId: 't1',
      title: 'Corrige o total',
      place: 'Loja',
      startedAt: '2026-11-28T12:00:00.000Z',
    });
    expect(recordingStatus(recording)).toEqual({
      text: '● Gravando · Loja',
      accessibleName: 'Gravando para a sessão Corrige o total, em Loja. Clique para parar.',
      tooltip:
        'Gravando para a sessão Corrige o total, em Loja.\nO texto entra no terminal sem Enter: confira e envie você.\nClique para parar.',
    });
    expect(recordingStatus(null)).toBeNull();
  });

  it('says terminal when the focused terminal has no session, or the session no project', () => {
    const bare = recordingOf({ terminal: 'terminal-2', session: null, workspace, now: NOW });
    expect(recordingStatus(bare)?.text).toBe('● Gravando · terminal');
    expect(recordingStatus(bare)?.accessibleName).toBe('Gravando no terminal. Clique para parar.');
    const loose = recordingOf({
      terminal: 'terminal-3',
      session: terminal({ projectId: null, title: null }),
      workspace: null,
      now: NOW,
    });
    expect(loose).toMatchObject({ place: 'terminal', title: 'Sessão sem título' });
    const gone = recordingOf({
      terminal: 'terminal-4',
      session: terminal({ projectId: 'p-gone' }),
      workspace,
      now: NOW,
    });
    expect(gone.place).toBe('terminal');
  });
});
