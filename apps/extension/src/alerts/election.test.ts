import { mkdtempSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  frontAfterLeaving,
  isCurrent,
  windowHoldingTheFront,
  type WindowRecord,
  windowToAlert,
} from './election.ts';
import {
  CLAIMS_FOLDER,
  claimAlert,
  currentWindows,
  decideAlert,
  removeWindowRecord,
  WINDOWS_FOLDER,
  writeWindowRecord,
} from './window-registry.ts';

const NOW = new Date('2026-11-27T15:00:00.000Z');

function record(overrides: Partial<WindowRecord>): WindowRecord {
  return {
    windowId: 'w1',
    pid: 100,
    folders: [],
    focused: false,
    focusedAt: null,
    seenAt: '2026-11-27T14:59:50.000Z',
    terminalPids: [],
    ...overrides,
  };
}

describe('which window shows the alert of a session', () => {
  it('is the window whose workspace holds the folder of the session', () => {
    const records = [
      record({ windowId: 'shop', folders: ['/work/loja'] }),
      record({ windowId: 'stock', folders: ['/work/estoque'], focused: true }),
    ];
    expect(windowToAlert(records, '/work/loja/src')).toBe('shop');
    expect(windowToAlert(records, '/work/loja')).toBe('shop');
  });

  it('prefers the deepest folder when two windows hold it', () => {
    const records = [
      record({ windowId: 'root', folders: ['/work'], focused: true }),
      record({ windowId: 'shop', folders: ['/work/loja'] }),
    ];
    expect(windowToAlert(records, '/work/loja/src')).toBe('shop');
  });

  it('breaks a tie by focus, then by the latest focus, then by id', () => {
    const same = ['/work/loja'];
    expect(
      windowToAlert(
        [
          record({ windowId: 'a', folders: same }),
          record({ windowId: 'b', folders: same, focused: true }),
        ],
        '/work/loja',
      ),
    ).toBe('b');
    expect(
      windowToAlert(
        [
          record({ windowId: 'a', folders: same, focusedAt: '2026-11-27T14:00:00.000Z' }),
          record({ windowId: 'b', folders: same, focusedAt: '2026-11-27T14:30:00.000Z' }),
        ],
        '/work/loja',
      ),
    ).toBe('b');
    expect(
      windowToAlert(
        [record({ windowId: 'b', folders: same }), record({ windowId: 'a', folders: same })],
        '/work/loja',
      ),
    ).toBe('a');
  });

  it('falls back to the focused window when no window holds the folder', () => {
    const records = [
      record({ windowId: 'shop', folders: ['/work/loja'] }),
      record({ windowId: 'empty', focused: true }),
    ];
    expect(windowToAlert(records, '/tmp/rascunho')).toBe('empty');
  });

  it('then to the window focused last, and to nobody without windows', () => {
    const records = [
      record({ windowId: 'old', focusedAt: '2026-11-27T10:00:00.000Z' }),
      record({ windowId: 'recent', focusedAt: '2026-11-27T14:00:00.000Z' }),
    ];
    expect(windowToAlert(records, '/tmp/rascunho')).toBe('recent');
    expect(windowToAlert([], '/tmp/rascunho')).toBeNull();
  });

  it('does not count a folder that only starts with the same letters', () => {
    const records = [
      record({ windowId: 'shop', folders: ['/work/loja'] }),
      record({ windowId: 'focused', focused: true }),
    ];
    expect(windowToAlert(records, '/work/loja-velha')).toBe('focused');
  });

  it('forgets a window that stopped announcing itself', () => {
    expect(isCurrent(record({ seenAt: '2026-11-27T14:59:00.000Z' }), NOW)).toBe(true);
    expect(isCurrent(record({ seenAt: '2026-11-27T14:58:00.000Z' }), NOW)).toBe(false);
  });
});

function dataFolder(): string {
  return mkdtempSync(join(tmpdir(), 'crowd-control-windows-'));
}

const alive = { isAlive: () => true, now: () => NOW };

describe('the windows announced in the data folder', () => {
  it('reads the current windows of live processes and skips broken files', () => {
    const folder = dataFolder();
    writeWindowRecord(folder, record({ windowId: 'live' }));
    writeWindowRecord(folder, record({ windowId: 'dead', pid: 200 }));
    writeWindowRecord(folder, record({ windowId: 'stale', seenAt: '2026-11-27T10:00:00.000Z' }));
    writeFileSync(join(folder, WINDOWS_FOLDER, 'broken.json'), '{');
    writeFileSync(join(folder, WINDOWS_FOLDER, 'notes.txt'), 'x');
    const windows = currentWindows(folder, { isAlive: (pid) => pid !== 200, now: () => NOW });
    expect(windows.map((each) => each.windowId)).toEqual(['live']);
  });

  it('removes the record of a window that closes', () => {
    const folder = dataFolder();
    writeWindowRecord(folder, record({ windowId: 'closing' }));
    removeWindowRecord(folder, 'closing');
    expect(currentWindows(folder, alive)).toEqual([]);
  });
});

describe('claiming an alert', () => {
  it('lets one window claim each alert, once', () => {
    const folder = dataFolder();
    expect(claimAlert({ dataFolder: folder, key: 't1@2026-11-27T14:00:00.000Z', now: NOW })).toBe(
      true,
    );
    expect(claimAlert({ dataFolder: folder, key: 't1@2026-11-27T14:00:00.000Z', now: NOW })).toBe(
      false,
    );
    expect(claimAlert({ dataFolder: folder, key: 't1@2026-11-27T14:05:00.000Z', now: NOW })).toBe(
      true,
    );
  });

  it('forgets claims older than a day', () => {
    const folder = dataFolder();
    mkdirSync(join(folder, CLAIMS_FOLDER), { recursive: true });
    const old = join(folder, CLAIMS_FOLDER, 'old');
    writeFileSync(old, '');
    const twoDaysAgo = new Date(NOW.getTime() - 1000 * 60 * 60 * 48);
    utimesSync(old, twoDaysAgo, twoDaysAgo);
    claimAlert({ dataFolder: folder, key: 'new', now: NOW });
    expect(readdirSync(join(folder, CLAIMS_FOLDER))).not.toContain('old');
  });
});

describe('deciding the alert in one window', () => {
  it('shows it in the chosen window only, and only once', () => {
    const folder = dataFolder();
    writeWindowRecord(folder, record({ windowId: 'shop', folders: ['/work/loja'] }));
    writeWindowRecord(folder, record({ windowId: 'other', focused: true }));
    const decide = (windowId: string) =>
      decideAlert({
        dataFolder: folder,
        windowId,
        directory: '/work/loja',
        key: 't1@since',
        dependencies: alive,
      });
    expect(decide('other')).toBe('another_window');
    expect(decide('shop')).toBe('show');
    expect(decide('shop')).toBe('already_shown');
  });
});

describe('which window holds the front of the assistant', () => {
  const shop = record({
    windowId: 'shop',
    folders: ['/work/loja'],
    focusedAt: '2026-11-27T14:58:00.000Z',
    front: { folders: ['/work/caixa'], sessionId: 'session-caixa' },
  });
  const stock = record({
    windowId: 'stock',
    folders: ['/work/estoque'],
    focusedAt: '2026-11-27T14:59:00.000Z',
  });
  const old = record({ windowId: 'old', folders: ['/work/velho'], focusedAt: null });

  it('is the focused window, with none focused the one focused last, and none when no window was ever focused', () => {
    expect(windowHoldingTheFront([shop, { ...stock, focused: true }])).toBe('stock');
    expect(windowHoldingTheFront([shop, stock, old])).toBe('stock');
    expect(windowHoldingTheFront([{ ...shop, focusedAt: '2026-11-27T15:00:00.000Z' }, stock])).toBe(
      'shop',
    );
    expect(windowHoldingTheFront([])).toBeNull();
    expect(windowHoldingTheFront([old, { ...old, windowId: 'older' }])).toBeNull();
  });

  it('a window that holds the front and leaves gives it to the window focused most recently, with that window front', () => {
    expect(frontAfterLeaving([shop, stock, old], 'stock')).toEqual({
      folders: ['/work/caixa'],
      sessionId: 'session-caixa',
    });
  });

  it('a record without a front gives the window folders, and the last window or one behind gives nothing', () => {
    expect(frontAfterLeaving([stock, old], 'stock')).toEqual({
      folders: ['/work/velho'],
      sessionId: null,
    });
    expect(frontAfterLeaving([stock], 'stock')).toBeNull();
    expect(frontAfterLeaving([shop, stock], 'shop')).toBeNull();
  });

  it('a record written without a front reads with none', () => {
    const folder = mkdtempSync(join(tmpdir(), 'cc-front-'));
    writeWindowRecord(folder, record({ windowId: 'plain', seenAt: NOW.toISOString() }));
    expect(currentWindows(folder, { isAlive: () => true, now: () => NOW })[0]?.front).toBeNull();
  });
});
