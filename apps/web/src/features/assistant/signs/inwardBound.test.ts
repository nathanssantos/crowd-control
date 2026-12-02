import { describe, expect, it } from 'vitest';
import { boundedLift, INWARD_KNEE_SHARE } from './pathSeams.ts';
import { pathUniformsOf } from './pathUniforms.ts';
import { placedFigure } from './signLayout.ts';
import { PATH_POINTS } from './signResample.ts';

const COMPACT = { width: 168, height: 168 };
const TAB = { width: 552, height: 144 };
const LISTENING_SWING = 0.72;
const LEVELS = [0, 0.5, 1, 2];
const MOMENTS = [0.3, 1.3, 2.5, 4.1];
const KEEPS_OF_RADIUS = 0.35;
const LAST_POINT = PATH_POINTS - 1;
const FULL_BOUND_SHARE = 0.999;

function heardHeight(level: number, time: number): (x: number) => number {
  return (x) =>
    Math.sin(Math.PI * Math.min(Math.max(x, 0), 1)) ** 1.5 *
    (0.05 + 0.62 * level) *
    (0.55 * Math.sin(x * 11 + time * 3.2) +
      0.3 * Math.sin(x * 23 - time * 4.6 + 1.3) +
      0.15 * Math.sin(x * 43 + time * 7.4));
}

interface Spot {
  x: number;
  y: number;
}

function spotAt(points: Float32Array, index: number): Spot {
  return { x: points[index * 2] ?? 0, y: points[index * 2 + 1] ?? 0 };
}

function closestToTheLoopCenter(
  canvas: { width: number; height: number },
  { level, time, bounded }: { level: number; time: number; bounded: boolean },
): number {
  const figure = placedFigure('listening', canvas);
  const { amplitude } = pathUniformsOf(
    { ...figure, fold: LISTENING_SWING, presence: 1, calm: 1 },
    { ...canvas, lineUnit: 1 },
  );
  const loop = Array.from({ length: PATH_POINTS }, (_, index) => index).filter(
    (index) => (figure.inwardBound[index] ?? 0) !== 0,
  );
  const fullBound = Math.max(...loop.map((index) => Math.abs(figure.inwardBound[index] ?? 0)));
  const awayFromTheLine = loop.filter(
    (index) => Math.abs(figure.inwardBound[index] ?? 0) >= fullBound * FULL_BOUND_SHARE,
  );
  const center = loop.reduce(
    (sum, index) => {
      const spot = spotAt(figure.points, index);
      return { x: sum.x + spot.x / loop.length, y: sum.y + spot.y / loop.length };
    },
    { x: 0, y: 0 },
  );
  const radius =
    loop.reduce((sum, index) => {
      const spot = spotAt(figure.points, index);
      return sum + Math.hypot(spot.x - center.x, spot.y - center.y);
    }, 0) / loop.length;
  const height = heardHeight(level, time);
  const closest = Math.min(
    ...awayFromTheLine.map((index) => {
      const before = spotAt(figure.points, Math.max(index - 1, 0));
      const after = spotAt(figure.points, Math.min(index + 1, LAST_POINT));
      const length = Math.hypot(after.x - before.x, after.y - before.y);
      const left = { x: -(after.y - before.y) / length, y: (after.x - before.x) / length };
      const raw = height(index / LAST_POINT) * amplitude;
      const lift = bounded ? boundedLift(raw, figure.inwardBound[index] ?? 0) : raw;
      const spot = spotAt(figure.points, index);
      return Math.hypot(spot.x + left.x * lift - center.x, spot.y + left.y * lift - center.y);
    }),
  );
  return closest / radius;
}

describe('the inward push on the listening loop', () => {
  it('leaves an outward lift and a small inward lift as they are', () => {
    expect(boundedLift(30, -0.1)).toBe(30);
    expect(boundedLift(-30, 0.1)).toBe(-30);
    expect(boundedLift(3, 0.1)).toBe(3);
    expect(boundedLift(10 * INWARD_KNEE_SHARE, 0.1)).toBe(10 * INWARD_KNEE_SHARE);
    expect(boundedLift(40, 0)).toBe(40);
  });

  it('never pushes inward past its limit, however loud', () => {
    for (const lift of [6, 10, 40, 400]) {
      expect(boundedLift(lift, 0.1)).toBeLessThanOrEqual(10);
      expect(boundedLift(-lift, -0.1)).toBeGreaterThanOrEqual(-10);
    }
    expect(boundedLift(5.01, 0.1) - boundedLift(4.99, 0.1)).toBeCloseTo(0.02, 3);
  });

  it('bounds only the loop of the listening line, and points at its middle', () => {
    const figure = placedFigure('listening', TAB);
    const bounded = Array.from(figure.inwardBound).filter((bound) => bound !== 0);
    expect(bounded.length).toBeGreaterThan(PATH_POINTS / 10);
    expect(bounded.length).toBeLessThan(PATH_POINTS / 2);
    expect(new Set(bounded.map(Math.sign))).toEqual(new Set([1]));
    expect(Array.from(placedFigure('muted', TAB).inwardBound).every((bound) => bound === 0)).toBe(
      true,
    );
  });

  it('keeps the loop open at any level, in the circle and in the tab', () => {
    const caved = [COMPACT, TAB].flatMap((canvas) =>
      LEVELS.flatMap((level) =>
        MOMENTS.map((time) => ({
          canvas: canvas.width,
          level,
          time,
          kept: closestToTheLoopCenter(canvas, { level, time, bounded: true }),
        })),
      ),
    );
    expect(caved.filter(({ kept }) => kept < KEEPS_OF_RADIUS)).toEqual([]);
  });

  it('without the bound the same loud voice caves the compact loop in', () => {
    const kept = Math.min(
      ...MOMENTS.map((time) => closestToTheLoopCenter(COMPACT, { level: 1, time, bounded: false })),
    );
    expect(kept).toBeLessThan(KEEPS_OF_RADIUS);
  });
});
