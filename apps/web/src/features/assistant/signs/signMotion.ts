import { type Canvas, type PlacedPath, placedLine, placedSign } from './signLayout.ts';
import type { SignId } from './signLibrary.ts';
import { PATH_POINTS, type ResampledPath } from './signResample.ts';

export const FOLD_MS = 400;
export const FADE_MS = 240;
export const DEFAULT_HOLD_MS = 1200;

export type FaceSign =
  { kind: 'symbol'; id: SignId; holdMs: number } | { kind: 'text'; text: string; holdMs: number };

export type Shape =
  | { kind: 'line' }
  | { kind: 'sign'; path: ResampledPath }
  | { kind: 'blend'; from: Shape; to: Shape; amount: number };

export interface SignTimeline {
  request: FaceSign | null;
  from: Shape;
  to: Shape;
  startedMs: number;
  returnsAtMs: number | null;
  reduced: boolean;
}

export interface ShapeNow {
  shape: Shape;
  presence: number;
  resting: boolean;
}

export interface ResolvedShape extends PlacedPath {
  fold: number;
}

const LINE: Shape = { kind: 'line' };

export function restingTimeline(): SignTimeline {
  return {
    request: null,
    from: LINE,
    to: LINE,
    startedMs: Number.NEGATIVE_INFINITY,
    returnsAtMs: null,
    reduced: false,
  };
}

function easedInOut(at: number): number {
  return at < 0.5 ? 4 * at * at * at : 1 - (-2 * at + 2) ** 3 / 2;
}

export function moveDurationMs(reduced: boolean): number {
  return reduced ? FADE_MS : FOLD_MS;
}

export function moveAt(
  elapsedMs: number,
  reduced: boolean,
): { progress: number; presence: number } {
  if (reduced) {
    const half = FADE_MS / 2;
    return {
      progress: elapsedMs >= half ? 1 : 0,
      presence: Math.min(Math.abs(elapsedMs - half) / half, 1),
    };
  }
  return { progress: easedInOut(Math.min(Math.max(elapsedMs / FOLD_MS, 0), 1)), presence: 1 };
}

function blended(from: Shape, to: Shape, amount: number): Shape {
  if (amount >= 1) return to;
  if (amount <= 0) return from;
  return { kind: 'blend', from, to, amount };
}

export function shapeAt(timeline: SignTimeline, nowMs: number): ShapeNow {
  const { progress, presence } = moveAt(nowMs - timeline.startedMs, timeline.reduced);
  const shape = blended(timeline.from, timeline.to, progress);
  return { shape, presence, resting: shape.kind === 'line' && presence >= 1 };
}

function moveTo(timeline: SignTimeline, options: { to: Shape; nowMs: number; reduced: boolean }) {
  return {
    from: shapeAt(timeline, options.nowMs).shape,
    to: options.to,
    startedMs: options.nowMs,
    reduced: options.reduced,
  };
}

export function advanceTimeline(
  timeline: SignTimeline,
  options: {
    request: FaceSign | null;
    pathOf: (sign: FaceSign) => ResampledPath | null;
    nowMs: number;
    reduced: boolean;
  },
): SignTimeline {
  const { request, nowMs, reduced } = options;
  if (request !== timeline.request) {
    const path = request === null ? null : options.pathOf(request);
    if (path === null || request === null) {
      return { ...moveTo(timeline, { to: LINE, nowMs, reduced }), request, returnsAtMs: null };
    }
    return {
      ...moveTo(timeline, { to: { kind: 'sign', path }, nowMs, reduced }),
      request,
      returnsAtMs: nowMs + moveDurationMs(reduced) + request.holdMs,
    };
  }
  if (timeline.returnsAtMs !== null && nowMs >= timeline.returnsAtMs) {
    return {
      request,
      from: timeline.to,
      to: LINE,
      startedMs: timeline.returnsAtMs,
      returnsAtMs: null,
      reduced,
    };
  }
  return timeline;
}

export function heldTimeline(sign: FaceSign | null, path: ResampledPath | null): SignTimeline {
  const shape: Shape = path === null ? LINE : { kind: 'sign', path };
  return {
    request: sign,
    from: shape,
    to: shape,
    startedMs: Number.NEGATIVE_INFINITY,
    returnsAtMs: null,
    reduced: false,
  };
}

export function resolvedShape(shape: Shape, canvas: Canvas): ResolvedShape {
  if (shape.kind === 'line') return { ...placedLine(canvas), fold: 0 };
  if (shape.kind === 'sign') return { ...placedSign(shape.path, canvas), fold: 1 };
  const from = resolvedShape(shape.from, canvas);
  const to = resolvedShape(shape.to, canvas);
  const points = new Float32Array(PATH_POINTS * 2);
  const ink = new Float32Array(PATH_POINTS);
  const keep = 1 - shape.amount;
  for (let index = 0; index < PATH_POINTS * 2; index += 1) {
    points[index] = (from.points[index] ?? 0) * keep + (to.points[index] ?? 0) * shape.amount;
  }
  for (let index = 0; index < PATH_POINTS; index += 1) {
    ink[index] = (from.ink[index] ?? 0) * keep + (to.ink[index] ?? 0) * shape.amount;
  }
  return { points, ink, fold: from.fold * keep + to.fold * shape.amount };
}
