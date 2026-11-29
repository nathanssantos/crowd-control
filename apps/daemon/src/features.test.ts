import type { FeatureSwitches } from '@crowd-control/protocol';
import { describe, expect, it, vi } from 'vitest';
import {
  BACKGROUND_PIECES,
  type BackgroundPiece,
  createFeatureSwitchboard,
  type StopPiece,
} from './features.ts';

function bench(stopOf: Partial<Record<BackgroundPiece, StopPiece>> = {}) {
  const settings: { features?: FeatureSwitches } = {};
  const log: string[] = [];
  const warnings: string[] = [];
  const pieces = Object.fromEntries(
    BACKGROUND_PIECES.map((piece) => [
      piece,
      () => {
        log.push(`start ${piece}`);
        return async () => {
          log.push(`stop ${piece}`);
          await stopOf[piece]?.();
        };
      },
    ]),
  ) as Record<BackgroundPiece, () => StopPiece>;
  const switchboard = createFeatureSwitchboard({
    settings: () => settings,
    pieces,
    warn: (message) => warnings.push(message),
  });
  return {
    switchboard,
    log,
    warnings,
    set: (features: FeatureSwitches) => {
      settings.features = { ...settings.features, ...features };
    },
    turn: async (features: FeatureSwitches) => {
      settings.features = { ...settings.features, ...features };
      log.length = 0;
      await switchboard.sync();
    },
    runningPieces: () => BACKGROUND_PIECES.filter((piece) => switchboard.running(piece)),
  };
}

describe('the feature switchboard', () => {
  it('starts every background piece when no feature was ever turned off', async () => {
    const board = bench();
    await board.switchboard.sync();
    expect(board.runningPieces()).toEqual([...BACKGROUND_PIECES]);
  });

  it('stops the assistant alone when only the assistant is turned off', async () => {
    const board = bench();
    await board.switchboard.sync();
    await board.turn({ assistant: false });
    expect(board.log).toEqual(['stop assistant']);
    expect(board.runningPieces()).toEqual(['terminalWatch', 'loopWatch', 'pendingWatch']);
  });

  it('keeps the terminal watch while sessions still need it, and stops it when the last one turns off', async () => {
    const board = bench();
    await board.switchboard.sync();
    await board.turn({ needsYou: false, assistant: false });
    expect(board.switchboard.running('terminalWatch')).toBe(true);
    await board.turn({ sessions: false });
    expect(board.log).toEqual(['stop terminalWatch']);
  });

  it('keeps the loop watch while the loops view is on, even with needs-you and the assistant off', async () => {
    const board = bench();
    await board.switchboard.sync();
    await board.turn({ needsYou: false, assistant: false });
    expect(board.runningPieces()).toEqual(['terminalWatch', 'loopWatch']);
    await board.turn({ loops: false });
    expect(board.log).toEqual(['stop loopWatch']);
  });

  it('runs nothing in the background with every feature off', async () => {
    const board = bench();
    await board.turn({ needsYou: false, sessions: false, loops: false, assistant: false });
    expect(board.log).toEqual([]);
    expect(board.runningPieces()).toEqual([]);
  });

  it('starts a stopped piece again when its feature comes back on, without a restart', async () => {
    const board = bench();
    await board.turn({ assistant: false, loops: false, needsYou: false });
    await board.turn({ assistant: true });
    expect(board.log).toEqual(['start loopWatch', 'start pendingWatch', 'start assistant']);
  });

  it('waits for a piece to finish stopping before it starts again', async () => {
    let finishStopping: () => void = () => undefined;
    const board = bench({
      assistant: () =>
        new Promise<void>((resolve) => {
          finishStopping = resolve;
        }),
    });
    await board.switchboard.sync();
    board.log.length = 0;
    board.set({ assistant: false });
    const off = board.switchboard.sync();
    await vi.waitFor(() => {
      expect(board.log).toEqual(['stop assistant']);
    });
    board.set({ assistant: true });
    const on = board.switchboard.sync();
    await Promise.resolve();
    expect(board.log).toEqual(['stop assistant']);
    finishStopping();
    await Promise.all([off, on]);
    expect(board.log).toEqual(['stop assistant', 'start assistant']);
  });

  it('stops every running piece when the service stops', async () => {
    const board = bench();
    await board.turn({ assistant: false });
    board.log.length = 0;
    await board.switchboard.stopAll();
    expect(board.log).toEqual(['stop terminalWatch', 'stop loopWatch', 'stop pendingWatch']);
  });

  it('keeps switching the other pieces when one fails to stop', async () => {
    const board = bench({ terminalWatch: () => Promise.reject(new Error('stuck')) });
    await board.switchboard.sync();
    await board.switchboard.stopAll();
    expect(board.runningPieces()).toEqual([]);
    expect(board.warnings).toEqual(['The terminalWatch did not stop cleanly: Error: stuck']);
  });
});
