import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { processIsAlive, watchOwner } from './owner-watch.ts';

describe('the owner watch', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls once when the owner is gone, and never while it lives', () => {
    vi.useFakeTimers();
    let alive = true;
    const gone = vi.fn();
    watchOwner(4321, { ownerGone: gone, isAlive: () => alive, intervalMs: 1000 });
    vi.advanceTimersByTime(5000);
    expect(gone).not.toHaveBeenCalled();
    alive = false;
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(5000);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it('stops watching when asked', () => {
    vi.useFakeTimers();
    const gone = vi.fn();
    const stop = watchOwner(4321, { ownerGone: gone, isAlive: () => false, intervalMs: 1000 });
    stop();
    vi.advanceTimersByTime(5000);
    expect(gone).not.toHaveBeenCalled();
  });

  it('knows a real process from one that exited', async () => {
    const child = spawn('sleep', ['30']);
    const pid = child.pid ?? 0;
    expect(processIsAlive(pid)).toBe(true);
    child.kill('SIGKILL');
    await new Promise((resolve) => child.once('exit', resolve));
    expect(processIsAlive(pid)).toBe(false);
    expect(processIsAlive(process.pid)).toBe(true);
  });
});
