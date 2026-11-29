import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { terminal } from '../testing/workspaces.ts';
import { cwdOfTerminal, outsideMessage, processOfSession, terminalOfSession } from './match.ts';
import { parentFromPs, processChain } from './process-chain.ts';

const OPEN = [
  { handle: 'other', processId: 300, cwd: '/tmp' },
  { handle: 'shop-folder', processId: 400, cwd: '/work/loja' },
  { handle: 'shop-shell', processId: 500, cwd: '/work/loja/' },
];

describe('the terminal of a session', () => {
  it('is the one whose shell is in the process chain of claude', () => {
    expect(
      terminalOfSession({
        session: terminal({ pid: 900 }),
        terminals: OPEN,
        processChain: [900, 500, 1],
      }),
    ).toEqual({
      kind: 'by_process',
      handle: 'shop-shell',
    });
  });

  it('falls back to the terminal in the folder of the session', () => {
    expect(terminalOfSession({ session: terminal(), terminals: OPEN, processChain: [] })).toEqual({
      kind: 'by_folder',
      handle: 'shop-folder',
    });
    expect(
      terminalOfSession({
        session: terminal({ pid: 901 }),
        terminals: OPEN,
        processChain: [901, 77],
      }),
    ).toEqual({
      kind: 'by_folder',
      handle: 'shop-folder',
    });
  });

  it('says the session is outside when no terminal matches', () => {
    expect(
      terminalOfSession({
        session: terminal({ directory: '/work/estoque' }),
        terminals: OPEN,
        processChain: [],
      }),
    ).toEqual({
      kind: 'outside',
      directory: '/work/estoque',
    });
    expect(
      terminalOfSession({
        session: terminal(),
        terminals: [{ handle: 'x', processId: null, cwd: null }],
        processChain: [],
      }),
    ).toEqual({
      kind: 'outside',
      directory: '/work/loja',
    });
  });

  it('says a session of another terminal program is outside, even in the same folder', () => {
    expect(
      terminalOfSession({
        session: terminal({ termProgram: 'iTerm.app' }),
        terminals: OPEN,
        processChain: [],
      }),
    ).toEqual({
      kind: 'outside',
      directory: '/work/loja',
    });
    expect(
      terminalOfSession({
        session: terminal({ termProgram: 'vscode' }),
        terminals: OPEN,
        processChain: [],
      }),
    ).toMatchObject({
      kind: 'by_folder',
    });
  });

  it('reads the pid of the session when the service sends it', () => {
    expect(processOfSession(terminal({ pid: 42 }))).toBe(42);
    expect(processOfSession(terminal({ pid: null }))).toBeNull();
    expect(processOfSession(terminal())).toBeNull();
  });

  it('explains where a session outside VS Code is', () => {
    expect(outsideMessage('/tmp/x')).toBe(
      'Esta sessão não roda num terminal desta janela do VS Code. Ela está em /tmp/x.',
    );
  });
});

describe('the folder of a terminal', () => {
  it('is where the shell is now, then where it started, then the workspace folder', () => {
    expect(cwdOfTerminal({ live: '/a', created: '/b', workspaceFolder: '/c' })).toBe('/a');
    expect(cwdOfTerminal({ live: null, created: '/b', workspaceFolder: '/c' })).toBe('/b');
    expect(cwdOfTerminal({ live: null, created: null, workspaceFolder: '/c' })).toBe('/c');
    expect(cwdOfTerminal({ live: null, created: null, workspaceFolder: null })).toBeNull();
  });
});

describe('the process chain', () => {
  it('climbs from a process to its parents, without the first process', () => {
    const parents: Record<number, number | null> = { 900: 500, 500: 400, 400: 1 };
    expect(processChain(900, (pid) => parents[pid] ?? null)).toEqual([900, 500, 400]);
    expect(processChain(null)).toEqual([]);
    expect(processChain(7, () => null)).toEqual([7]);
  });

  it('stops after a few levels', () => {
    expect(processChain(1000, (pid) => pid - 1)).toHaveLength(6);
  });

  it('reads the parent of a real process, and nothing for a process that is gone', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)']);
    const pid = child.pid ?? 0;
    expect(parentFromPs(pid)).toBe(process.pid);
    expect(processChain(pid).slice(0, 2)).toEqual([pid, process.pid]);
    child.kill();
    await new Promise((resolve) => child.on('exit', resolve));
    expect(parentFromPs(pid)).toBeNull();
  });

  it('reads no parent for the first process', () => {
    expect(parentFromPs(1)).toBeNull();
  });
});
