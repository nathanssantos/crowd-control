import { describe, expect, it } from 'vitest';
import {
  echoToward,
  fallbackHeight,
  levelToward,
  lookOf,
  motionFor,
  weightsFor,
  weightsToward,
} from './faceMotion.ts';

describe('how the face moves', () => {
  it('unavailable looks like muted: flat and dim', () => {
    expect(lookOf('unavailable')).toBe('muted');
    expect(lookOf('thinking')).toBe('thinking');
  });

  it('a state is one look at full weight', () => {
    expect(weightsFor('waiting')).toEqual({
      idle: 0,
      listening: 0,
      thinking: 0,
      speaking: 0,
      waiting: 1,
      muted: 0,
    });
  });

  it('a change of state blends over a short time instead of jumping', () => {
    const halfway = weightsToward(weightsFor('idle'), weightsFor('speaking'), 0.1);
    expect(halfway.speaking).toBeGreaterThan(0.3);
    expect(halfway.speaking).toBeLessThan(0.7);
    expect(halfway.idle + halfway.speaking).toBeCloseTo(1);
    expect(weightsToward(halfway, weightsFor('speaking'), 2).speaking).toBeCloseTo(1);
  });

  it('the level rises faster than it falls', () => {
    const rise = levelToward(0, 1, 0.05);
    const fall = 1 - levelToward(1, 0, 0.05);
    expect(rise).toBeGreaterThan(fall);
  });

  it('the echo follows the voice from behind', () => {
    expect(echoToward(0, 1, 0.05)).toBeLessThan(levelToward(0, 1, 0.05));
  });

  it('asking for less motion slows it, lowers the reaction and drops the cuts', () => {
    expect(motionFor(true)).toEqual({ pace: 0.25, levelShare: 0.55, glitches: 0 });
    expect(motionFor(false)).toEqual({ pace: 1, levelShare: 1, glitches: 1 });
  });

  it('the fallback line rests at its ends, is flat when muted, and grows with the voice', () => {
    const quiet = { input: 0, output: 0 };
    expect(fallbackHeight(0, 3, weightsFor('speaking'), quiet)).toBeCloseTo(0);
    expect(fallbackHeight(0.4, 3, weightsFor('muted'), { input: 1, output: 1 })).toBe(0);
    const soft = Math.abs(fallbackHeight(0.37, 1, weightsFor('speaking'), quiet));
    const loud = Math.abs(fallbackHeight(0.37, 1, weightsFor('speaking'), { input: 0, output: 1 }));
    expect(loud).toBeGreaterThan(soft);
  });
});
