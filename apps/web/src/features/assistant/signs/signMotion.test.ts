import { describe, expect, it } from 'vitest';
import { SIGNS } from './signLibrary.ts';
import {
  advanceTimeline,
  type FaceSign,
  FADE_MS,
  FOLD_MS,
  RESTING_LINE,
  resolvedShape,
  restingTimeline,
  type Shape,
  type SignTimeline,
  shapeAt,
} from './signMotion.ts';
import { PATH_POINTS, type ResampledPath, resampled } from './signResample.ts';

const HOLD_MS = 1200;
const CANVAS = { width: 600, height: 200 };
const heart: FaceSign = { kind: 'symbol', id: 'heart', holdMs: HOLD_MS };
const done: FaceSign = { kind: 'symbol', id: 'done', holdMs: HOLD_MS };
const empty: FaceSign = { kind: 'text', text: '', holdMs: HOLD_MS };

function pathOf(sign: FaceSign): ResampledPath | null {
  return sign.kind === 'symbol' ? resampled(SIGNS[sign.id]) : null;
}

function run(steps: { atMs: number; request: FaceSign | null; reduced?: boolean }[]): SignTimeline {
  return steps.reduce(
    (timeline, step) =>
      advanceTimeline(timeline, {
        request: step.request,
        rest: RESTING_LINE,
        pathOf,
        nowMs: step.atMs,
        reduced: step.reduced ?? false,
      }),
    restingTimeline(),
  );
}

function foldAt(timeline: SignTimeline, nowMs: number): number {
  return resolvedShape(shapeAt(timeline, nowMs).shape, { canvas: CANVAS, time: 0 }).fold;
}

describe('how a sign comes and goes', () => {
  it('folds from the line into the sign, holds it, and goes back to the line', () => {
    const started = run([{ atMs: 0, request: heart }]);
    expect(foldAt(started, 0)).toBe(0);
    expect(foldAt(started, FOLD_MS / 2)).toBeCloseTo(0.5);
    expect(foldAt(started, FOLD_MS)).toBe(1);
    const holding = run([
      { atMs: 0, request: heart },
      { atMs: FOLD_MS + HOLD_MS - 1, request: heart },
    ]);
    expect(foldAt(holding, FOLD_MS + HOLD_MS - 1)).toBe(1);
    const back = FOLD_MS + HOLD_MS;
    const leaving = run([
      { atMs: 0, request: heart },
      { atMs: back, request: heart },
    ]);
    expect(foldAt(leaving, back + FOLD_MS / 2)).toBeCloseTo(0.5);
    expect(shapeAt(leaving, back + FOLD_MS).resting).toBe(true);
  });

  it('the points travel: halfway, each point sits between the line and the sign', () => {
    const timeline = run([{ atMs: 0, request: heart }]);
    const line = resolvedShape({ kind: 'line' }, { canvas: CANVAS, time: 0 });
    const sign = resolvedShape(
      { kind: 'sign', path: resampled(SIGNS.heart) },
      { canvas: CANVAS, time: 0 },
    );
    const half = resolvedShape(shapeAt(timeline, FOLD_MS / 2).shape, { canvas: CANVAS, time: 0 });
    const index = Math.floor(PATH_POINTS / 3);
    expect(half.points[index * 2]).toBeCloseTo(
      ((line.points[index * 2] ?? 0) + (sign.points[index * 2] ?? 0)) / 2,
      3,
    );
  });

  it('the same request does not start again', () => {
    const once = run([{ atMs: 0, request: heart }]);
    const again = run([
      { atMs: 0, request: heart },
      { atMs: 100, request: heart },
    ]);
    expect(again.startedMs).toBe(once.startedMs);
  });

  it('a new sign replaces the one held without passing through the line', () => {
    const swapAt = FOLD_MS + 300;
    const timeline = run([
      { atMs: 0, request: heart },
      { atMs: swapAt, request: done },
    ]);
    expect(timeline.from).toEqual({ kind: 'sign', path: resampled(SIGNS.heart) });
    expect(foldAt(timeline, swapAt + FOLD_MS / 2)).toBe(1);
  });

  it('taking the sign away sends it back to the line at once', () => {
    const timeline = run([
      { atMs: 0, request: heart },
      { atMs: FOLD_MS, request: null },
    ]);
    expect(timeline.to).toEqual({ kind: 'line' });
    expect(shapeAt(timeline, 2 * FOLD_MS).resting).toBe(true);
  });

  it('a text with nothing to draw stays on the line', () => {
    expect(shapeAt(run([{ atMs: 0, request: empty }]), FOLD_MS).resting).toBe(true);
  });

  it('with reduced motion the sign fades out and in, with no travel', () => {
    const timeline = run([{ atMs: 0, request: heart, reduced: true }]);
    expect(shapeAt(timeline, FADE_MS / 4)).toMatchObject({ presence: 0.5 });
    expect(foldAt(timeline, FADE_MS / 2 - 1)).toBe(0);
    expect(foldAt(timeline, FADE_MS / 2)).toBe(1);
    expect(shapeAt(timeline, FADE_MS)).toMatchObject({ presence: 1 });
    expect(timeline.returnsAtMs).toBe(FADE_MS + HOLD_MS);
  });
});

describe('the pen between strokes in a bend', () => {
  const thinking: Shape = { kind: 'sign', path: resampled(SIGNS.thinking) };
  const listening: Shape = { kind: 'figure', figure: 'listening' };
  const inkAt = (from: Shape, to: Shape, amount: number) =>
    resolvedShape({ kind: 'blend', from, to, amount }, { canvas: CANVAS, time: 0 }).ink;
  const dimmest = (ink: Float32Array) => Math.min(...Array.from(ink).slice(0, PATH_POINTS - 1));

  it('stays lit through most of the bend, so the line never shows in pieces', () => {
    for (const amount of [0.02, 0.3, 0.5, 0.98]) {
      expect(dimmest(inkAt(thinking, listening, amount))).toBe(1);
      expect(dimmest(inkAt(thinking, { kind: 'line' }, amount))).toBe(1);
      expect(dimmest(inkAt({ kind: 'line' }, thinking, 1 - amount))).toBe(1);
    }
  });

  it('lifts only at the end of the bend into the dots', () => {
    expect(dimmest(inkAt({ kind: 'line' }, thinking, 0.99))).toBeGreaterThan(0);
    expect(dimmest(inkAt({ kind: 'line' }, thinking, 0.99))).toBeLessThan(1);
    expect(dimmest(inkAt(listening, thinking, 0.999))).toBeLessThan(0.01);
  });
});
