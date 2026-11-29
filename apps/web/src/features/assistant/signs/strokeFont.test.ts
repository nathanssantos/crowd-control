import { describe, expect, it } from 'vitest';
import { flattened } from './signResample.ts';
import { glyphOf, smoothed, TEXT_LIMIT, textPath } from './strokeFont.ts';

const PORTUGUESE_ACCENTS = 'áàâãéêíóôõúç';
const LARGEST_DOT = 2;
const DRAWABLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?-+%()';

function lowest(text: string): number {
  const path = textPath(text);
  return Math.min(...(path?.strokes.flatMap(flattened).map(([, y]) => y) ?? []));
}

describe('the single-stroke font', () => {
  it.each(Array.from(DRAWABLE))('has a glyph for %s', (character) => {
    expect(glyphOf(character)?.strokes.length).toBeGreaterThan(0);
  });

  it.each(Array.from(PORTUGUESE_ACCENTS.replace('í', '')))(
    'writes %s with one more stroke than the plain letter',
    (character) => {
      const plain = character.normalize('NFD').charAt(0);
      expect(textPath(character)?.strokes.length).toBe((textPath(plain)?.strokes.length ?? 0) + 1);
    },
  );

  it('the accented i trades its dot for the accent', () => {
    const strokes = textPath('í')?.strokes ?? [];
    expect(strokes).toHaveLength(textPath('i')?.strokes.length ?? 0);
    const smallest = Math.min(
      ...strokes.map((stroke) => {
        const points = flattened(stroke);
        const xs = points.map(([x]) => x);
        const ys = points.map(([, y]) => y);
        return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      }),
    );
    expect(smallest).toBeGreaterThan(LARGEST_DOT);
  });

  it('the cedilla hangs below the letter', () => {
    expect(lowest('ç')).toBeLessThan(lowest('c'));
  });

  it('lays out one short line, centered on the middle', () => {
    const path = textPath('ok');
    const points = path?.strokes.flatMap(flattened) ?? [];
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0);
    expect(Math.min(...ys) + Math.max(...ys)).toBeCloseTo(0);
    expect(path?.fit).toBe('text');
  });

  it('keeps the text short and skips what it cannot draw', () => {
    const long = textPath('a'.repeat(TEXT_LIMIT + 10));
    expect(long?.strokes.length).toBe((glyphOf('a')?.strokes.length ?? 0) * TEXT_LIMIT);
    expect(textPath('ok 🙂')?.strokes.length).toBe(textPath('ok')?.strokes.length);
    expect(textPath('   ')).toBeNull();
    expect(textPath('🙂')).toBeNull();
  });

  it('rounds the gentle turns of a letter and keeps its sharp corners', () => {
    const gentle = smoothed([
      [0, 0],
      [1, 0],
      [2, 0.3],
    ]);
    expect(gentle.segments.map((segment) => segment.kind)).toEqual(['line', 'quadratic', 'line']);
    const sharp = smoothed([
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
    expect(sharp.segments).toEqual([
      { kind: 'line', to: [1, 0] },
      { kind: 'line', to: [1, 1] },
    ]);
  });
});
