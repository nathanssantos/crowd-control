import type { LevelsFrame } from '@crowd-control/protocol';

export const LEVELS_EVERY_MS = 33;

export type LevelsListener = (frame: LevelsFrame) => void;

export interface LevelsBroadcast {
  publish: (levels: { input: number; output: number }) => void;
  subscribe: (listener: LevelsListener) => () => void;
}

export function createLevelsBroadcast(
  options: {
    now?: () => number;
    schedule?: (task: () => void, delayMs: number) => void;
  } = {},
): LevelsBroadcast {
  const now = options.now ?? Date.now;
  const schedule =
    options.schedule ??
    ((task, delayMs) => {
      setTimeout(task, delayMs).unref();
    });
  const listeners = new Set<LevelsListener>();
  let latest: LevelsFrame | null = null;
  let scheduled = false;
  let sentAt = Number.NEGATIVE_INFINITY;

  const flush = () => {
    scheduled = false;
    const frame = latest;
    latest = null;
    if (frame === null) return;
    sentAt = now();
    for (const listener of [...listeners]) listener(frame);
  };

  return {
    publish: ({ input, output }) => {
      if (listeners.size === 0) return;
      latest = { input, output, at: now() };
      if (scheduled) return;
      scheduled = true;
      schedule(flush, Math.max(0, LEVELS_EVERY_MS - (now() - sentAt)));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
