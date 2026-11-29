import type { LevelsFrame } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createLevelsBroadcast, LEVELS_EVERY_MS } from './levels-broadcast.ts';

function bench() {
  let now = 1000;
  const scheduled: { task: () => void; delayMs: number }[] = [];
  const broadcast = createLevelsBroadcast({
    now: () => now,
    schedule: (task, delayMs) => scheduled.push({ task, delayMs }),
  });
  const run = () => {
    const next = scheduled.shift();
    if (next === undefined) throw new Error('nothing was scheduled');
    now += next.delayMs;
    next.task();
  };
  return { broadcast, scheduled, run, advance: (ms: number) => (now += ms) };
}

describe('the live channel of the sound levels', () => {
  it('with nobody listening, nothing is kept or scheduled', () => {
    const { broadcast, scheduled } = bench();
    broadcast.publish({ input: 0.5, output: 0 });
    expect(scheduled).toEqual([]);
  });

  it('sends at most one frame per interval: the most recent one', () => {
    const { broadcast, run } = bench();
    const frames: LevelsFrame[] = [];
    broadcast.subscribe((frame) => frames.push(frame));
    broadcast.publish({ input: 0.1, output: 0 });
    broadcast.publish({ input: 0.2, output: 0 });
    broadcast.publish({ input: 0.3, output: 0.4 });
    run();
    expect(frames).toEqual([{ input: 0.3, output: 0.4, at: 1000 }]);
  });

  it('the spectrum travels in the same frame as the levels', () => {
    const { broadcast, run } = bench();
    const frames: LevelsFrame[] = [];
    broadcast.subscribe((frame) => frames.push(frame));
    const inputBands = Array.from({ length: 24 }, (_, band) => band / 24);
    const outputBands = Array.from({ length: 24 }, () => 0);
    broadcast.publish({ input: 0.3, output: 0, inputBands, outputBands });
    run();
    expect(frames).toEqual([{ input: 0.3, output: 0, inputBands, outputBands, at: 1000 }]);
  });

  it('the next frame waits for the rest of the interval', () => {
    const { broadcast, run, scheduled, advance } = bench();
    broadcast.subscribe(() => undefined);
    broadcast.publish({ input: 0.1, output: 0 });
    run();
    advance(10);
    broadcast.publish({ input: 0.2, output: 0 });
    expect(scheduled[0]?.delayMs).toBe(LEVELS_EVERY_MS - 10);
  });

  it('a listener that left gets nothing more', () => {
    const { broadcast, run } = bench();
    const frames: LevelsFrame[] = [];
    const stop = broadcast.subscribe((frame) => frames.push(frame));
    stop();
    broadcast.subscribe(() => undefined);
    broadcast.publish({ input: 0.1, output: 0 });
    run();
    expect(frames).toEqual([]);
  });

  it('a flush with nothing new sends nothing', () => {
    const { broadcast, run, scheduled } = bench();
    const frames: LevelsFrame[] = [];
    broadcast.subscribe((frame) => frames.push(frame));
    broadcast.publish({ input: 0.1, output: 0 });
    const flush = scheduled[0]?.task;
    run();
    flush?.();
    expect(frames).toHaveLength(1);
  });

  it('the default schedule uses a real timer', async () => {
    const broadcast = createLevelsBroadcast();
    const frames: LevelsFrame[] = [];
    broadcast.subscribe((frame) => frames.push(frame));
    broadcast.publish({ input: 0.1, output: 0.2 });
    await expect.poll(() => frames.length).toBe(1);
  });
});
