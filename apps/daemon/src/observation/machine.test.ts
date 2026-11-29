import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAlive, later, modifiedAt } from './machine.ts';

const NO_SUCH_PROCESS = 2 ** 22 + 7;

afterEach(() => {
  vi.useRealTimers();
});

describe('what the machine says', () => {
  it('this process is alive, and a process that does not exist is not', () => {
    expect(isAlive(process.pid)).toBe(true);
    expect(isAlive(NO_SUCH_PROCESS)).toBe(false);
  });

  it('a file has a modification time, and a missing file has none', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'machine-')), 'state.json');
    expect(modifiedAt(file)).toBeNull();
    writeFileSync(file, '{}');
    expect(modifiedAt(file)).toBeGreaterThan(0);
  });

  it('a later task runs after its delay, and a cancelled one never runs', () => {
    vi.useFakeTimers();
    const ran: string[] = [];
    later(1000, () => ran.push('kept'));
    const cancel = later(1000, () => ran.push('cancelled'));
    cancel();
    vi.advanceTimersByTime(999);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual(['kept']);
  });
});
