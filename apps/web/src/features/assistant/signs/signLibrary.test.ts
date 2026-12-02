import { describe, expect, it } from 'vitest';
import { SIGN_IDS, SIGNS, isSignId } from './signLibrary.ts';
import { flattened } from './signResample.ts';

const FEWEST_STROKES_THAT_READ = 4;

describe('the library of signs', () => {
  it('has the first set the plan lists', () => {
    expect(SIGN_IDS).toEqual([
      'done',
      'refused',
      'doubt',
      'attention',
      'thinking',
      'lock',
      'unlocked',
      'heart',
      'smile',
      'wink',
      'thumbsUp',
      'sleep',
      'magnifier',
      'envelope',
      'clock',
      'lightBulb',
      'musicalNote',
      'arrowUp',
      'infinity',
    ]);
  });

  it.each(SIGN_IDS)('%s stays inside the circle of the round widget', (id) => {
    const farthest = Math.max(
      ...SIGNS[id].strokes.flatMap(flattened).map(([x, y]) => Math.hypot(x, y)),
    );
    expect(farthest).toBeLessThanOrEqual(1);
  });

  it.each(SIGN_IDS)('%s is drawn with few strokes', (id) => {
    expect(SIGNS[id].strokes.length).toBeLessThanOrEqual(FEWEST_STROKES_THAT_READ);
  });

  it('opens the padlock by lifting its shackle: the body and the keyhole stay where they are', () => {
    const [closedShackle, ...closedRest] = SIGNS.lock.strokes;
    const [openShackle, ...openRest] = SIGNS.unlocked.strokes;
    expect(openRest).toEqual(closedRest);
    const lowest = (stroke: typeof closedShackle) =>
      stroke === undefined ? Number.NaN : Math.min(...flattened(stroke).map(([, y]) => y));
    expect(lowest(openShackle)).toBeGreaterThan(lowest(closedShackle));
  });

  it('knows its own ids and nothing else', () => {
    expect(isSignId('heart')).toBe(true);
    expect(isSignId('toString')).toBe(false);
    expect(isSignId('dragon')).toBe(false);
  });
});
