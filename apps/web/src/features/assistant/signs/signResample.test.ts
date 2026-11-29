import { describe, expect, it } from 'vitest';
import { circle, polyline, sign } from './signPath.ts';
import { flattened, PATH_POINTS, pointBudget, resampled } from './signResample.ts';

function pointAt(points: Float32Array, index: number): [number, number] {
  return [points[index * 2] ?? Number.NaN, points[index * 2 + 1] ?? Number.NaN];
}

describe('resampling a sign to the points of the line', () => {
  it('always gives the same number of points as the line has', () => {
    const path = resampled(sign(polyline([-1, 0], [1, 0])));
    expect(path.points).toHaveLength(PATH_POINTS * 2);
    expect(path.ink).toHaveLength(PATH_POINTS);
  });

  it('spaces the points evenly by arc length along a stroke', () => {
    const path = resampled(sign(polyline([-1, 0], [0, 0], [0, 3])));
    const gaps = Array.from({ length: PATH_POINTS - 1 }, (_, index) => {
      const [ax, ay] = pointAt(path.points, index);
      const [bx, by] = pointAt(path.points, index + 1);
      return Math.hypot(bx - ax, by - ay);
    });
    const corner = gaps.findIndex((gap) => gap < Math.max(...gaps) * 0.99);
    gaps.splice(corner, 1);
    for (const gap of gaps) expect(gap).toBeCloseTo(4 / (PATH_POINTS - 1), 2);
  });

  it('lifts the pen between strokes and at the end', () => {
    const path = resampled(sign(polyline([-1, 0], [0, 0]), polyline([0, 1], [1, 1])));
    const lifts = Array.from(path.ink).flatMap((ink, index) => (ink === 0 ? [index] : []));
    expect(lifts).toEqual([PATH_POINTS / 2 - 1, PATH_POINTS - 1]);
    expect(pointAt(path.points, PATH_POINTS / 2 - 1)).toEqual([0, 0]);
    expect(pointAt(path.points, PATH_POINTS / 2)).toEqual([0, 1]);
  });

  it('gives a longer stroke more points, and every stroke at least two', () => {
    expect(pointBudget([3, 1], 10)).toEqual([7, 3]);
    expect(pointBudget([100, 0], 10)).toEqual([8, 2]);
    expect(pointBudget([1, 1, 1], 12).reduce((sum, count) => sum + count, 0)).toBe(12);
    expect(() => pointBudget([1, 1, 1], 5)).toThrow();
  });

  it('a circle stays round once flattened', () => {
    for (const [x, y] of flattened(circle([0.5, -0.5], 0.4))) {
      expect(Math.hypot(x - 0.5, y + 0.5)).toBeCloseTo(0.4, 3);
    }
  });
});
