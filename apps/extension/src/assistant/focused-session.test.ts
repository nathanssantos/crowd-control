import { describe, expect, it } from 'vitest';
import { STOCK, terminal } from '../testing/workspaces.ts';
import type { ProjectPaths } from './focused-session.ts';
import { parentsOfTable } from '../terminals/process-chain.ts';
import { faceFolderOf, sameFocus, sessionOfTerminal, windowFrontOf } from './focused-session.ts';

const WINDOW_FOLDERS = ['/work/loja'];
const SHOP_SHELL = 500;
const STOCK_SHELL = 600;
const PLAIN_SHELL = 700;
const PROCESSES = parentsOfTable(
  [
    `  ${String(SHOP_SHELL)}     90`,
    `  ${String(STOCK_SHELL)}    90`,
    `  ${String(PLAIN_SHELL)}    90`,
    `  910   ${String(SHOP_SHELL)}`,
    `  920   ${String(STOCK_SHELL)}`,
    '',
  ].join('\n'),
);
const PROJECTS: ProjectPaths = { 'p-shop': { path: '/work/loja' }, [STOCK.id]: STOCK };
const SESSIONS = [
  terminal({ id: 'shop-session', pid: 910, termProgram: 'vscode' }),
  terminal({
    id: 'stock-session',
    projectId: STOCK.id,
    directory: STOCK.path,
    pid: 920,
    termProgram: 'vscode',
  }),
];

function frontOfTerminal(focused: { processId: number | null; cwd: string | null } | null) {
  const focusedSession = sessionOfTerminal({
    terminal: focused,
    sessions: SESSIONS,
    projects: PROJECTS,
    parentOf: PROCESSES,
  });
  return {
    front: windowFrontOf({ workspaceFolders: WINDOW_FOLDERS, focusedSession }),
    faceFolder: faceFolderOf({ windowFolder: WINDOW_FOLDERS[0] ?? null, focusedSession }),
  };
}

describe('the front of a window follows its focused terminal', () => {
  it('a terminal running a Claude session of another project makes that project the front, with its session', () => {
    expect(frontOfTerminal({ processId: STOCK_SHELL, cwd: '/work/loja' })).toEqual({
      front: { folders: [STOCK.path], sessionId: 'stock-session' },
      faceFolder: STOCK.path,
    });
  });

  it("a terminal running a Claude session of the window's own project keeps its folder and attaches that session", () => {
    expect(frontOfTerminal({ processId: SHOP_SHELL, cwd: '/work/loja' })).toEqual({
      front: { folders: WINDOW_FOLDERS, sessionId: 'shop-session' },
      faceFolder: '/work/loja',
    });
  });

  it('a terminal without a Claude session goes back to the window folders, even when it sits in the folder of a session', () => {
    expect(frontOfTerminal({ processId: PLAIN_SHELL, cwd: STOCK.path })).toEqual({
      front: { folders: WINDOW_FOLDERS, sessionId: null },
      faceFolder: '/work/loja',
    });
  });

  it('a window with no terminal shows its own folders', () => {
    expect(frontOfTerminal(null)).toEqual({
      front: { folders: WINDOW_FOLDERS, sessionId: null },
      faceFolder: '/work/loja',
    });
  });

  it('a terminal whose process is not known yet is not taken for a session', () => {
    expect(frontOfTerminal({ processId: null, cwd: STOCK.path }).front.sessionId).toBeNull();
  });
});

describe('the session of a terminal', () => {
  it('never is a session that runs outside the editor, even in that shell', () => {
    expect(
      sessionOfTerminal({
        terminal: { processId: STOCK_SHELL, cwd: null },
        sessions: [terminal({ id: 'iterm', pid: 920, termProgram: 'iTerm.app' })],
        projects: PROJECTS,
        parentOf: PROCESSES,
      }),
    ).toBeNull();
  });

  it('is the session with the newest activity when two ran in the same shell', () => {
    expect(
      sessionOfTerminal({
        terminal: { processId: STOCK_SHELL, cwd: null },
        sessions: [
          terminal({ id: 'older', pid: 920, lastActivityAt: '2026-11-27T12:01:00.000Z' }),
          terminal({ id: 'newer', pid: 920, lastActivityAt: '2026-11-27T12:09:00.000Z' }),
        ],
        projects: PROJECTS,
        parentOf: PROCESSES,
      })?.sessionId,
    ).toBe('newer');
  });

  it('without a known process, is the session in the folder of the terminal', () => {
    expect(
      sessionOfTerminal({
        terminal: { processId: PLAIN_SHELL, cwd: `${STOCK.path}/` },
        sessions: [terminal({ id: 'no-process', projectId: null, directory: STOCK.path })],
        projects: PROJECTS,
        parentOf: PROCESSES,
      }),
    ).toEqual({ sessionId: 'no-process', folder: STOCK.path });
    expect(
      sessionOfTerminal({
        terminal: { processId: PLAIN_SHELL, cwd: null },
        sessions: [terminal({ id: 'no-process', projectId: null, directory: STOCK.path })],
        projects: PROJECTS,
        parentOf: PROCESSES,
      }),
    ).toBeNull();
  });
});

describe('the folder of a focused session', () => {
  it('is the folder of its registered project, even when it runs in a folder inside it', () => {
    const inside = `${STOCK.path}/frontend`;
    const sessions = [terminal({ id: 'inside', projectId: STOCK.id, directory: inside, pid: 920 })];
    const focused = { processId: STOCK_SHELL, cwd: null };
    expect(
      sessionOfTerminal({ terminal: focused, sessions, projects: PROJECTS, parentOf: PROCESSES })
        ?.folder,
    ).toBe(STOCK.path);
    expect(
      sessionOfTerminal({ terminal: focused, sessions, projects: {}, parentOf: PROCESSES })?.folder,
    ).toBe(inside);
  });
});

describe('two focuses', () => {
  it('are the same only with the same session in the same folder', () => {
    const stock = { sessionId: 'stock-session', folder: STOCK.path };
    expect(sameFocus(null, null)).toBe(true);
    expect(sameFocus(stock, { ...stock })).toBe(true);
    expect(sameFocus(stock, null)).toBe(false);
    expect(sameFocus(stock, { ...stock, sessionId: 'other' })).toBe(false);
  });
});
