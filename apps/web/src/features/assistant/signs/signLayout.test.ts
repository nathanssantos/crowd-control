import { describe, expect, it } from 'vitest';
import {
  placedLine,
  placedSign,
  SIGN_SHARE_OF_SIDE,
  TEXT_SHARE_OF_ELLIPSE,
  TEXT_SHARE_OF_SIDE,
} from './signLayout.ts';
import { SIGNS } from './signLibrary.ts';
import { PATH_POINTS, resampled } from './signResample.ts';
import { textPath } from './strokeFont.ts';

const COMPACT = { width: 336, height: 336 };
const TAB = { width: 1104, height: 288 };

function extentOf(points: Float32Array) {
  const xs = Array.from({ length: PATH_POINTS }, (_, index) => points[index * 2] ?? 0);
  const ys = Array.from({ length: PATH_POINTS }, (_, index) => points[index * 2 + 1] ?? 0);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    bottom: Math.min(...ys),
    top: Math.max(...ys),
  };
}

describe('placing a sign on the canvas', () => {
  it('the line goes from edge to edge across the middle', () => {
    const line = placedLine(TAB);
    expect(extentOf(line.points)).toEqual({ left: 0, right: 1104, bottom: 144, top: 144 });
  });

  it('a sign is centered and scaled to the smaller side, in every size', () => {
    for (const canvas of [COMPACT, TAB]) {
      const box = Math.min(canvas.width, canvas.height) * SIGN_SHARE_OF_SIDE;
      const { left, right, bottom, top } = extentOf(
        placedSign(resampled(SIGNS.arrowUp), canvas).points,
      );
      expect((left + right) / 2).toBeCloseTo(canvas.width / 2, 0);
      expect(top - bottom).toBeCloseTo(box * 0.78, 0);
      expect((top + bottom) / 2).toBeCloseTo(canvas.height / 2, 0);
    }
  });

  it('text keeps inside the round widget, and takes half the height of the wide tab', () => {
    const text = textPath('10');
    if (text === null) throw new Error('no text');
    const round = extentOf(placedSign(resampled(text), COMPACT).points);
    const corner = Math.hypot(
      (round.right - round.left) / 2 / (COMPACT.width * TEXT_SHARE_OF_ELLIPSE),
      (round.top - round.bottom) / 2 / (COMPACT.height * TEXT_SHARE_OF_ELLIPSE),
    );
    expect(corner).toBeLessThanOrEqual(0.5 + 1e-6);
    const wide = extentOf(placedSign(resampled(text), TAB).points);
    expect(wide.top - wide.bottom).toBeCloseTo(TAB.height * TEXT_SHARE_OF_SIDE, 0);
  });
});
