import { blendedSeams, touchingSeams } from './pathSeams.ts';
import {
  bobbed,
  type Canvas,
  type PlacedPath,
  placedFigure,
  placedLine,
  placedSign,
  type RestingFigure,
  signBoxOf,
} from './signLayout.ts';
import type { SignId } from './signLibrary.ts';
import { PATH_POINTS, type ResampledPath } from './signResample.ts';

export const FOLD_MS = 400;
export const FADE_MS = 240;
export const DEFAULT_HOLD_MS = 1200;
const PEN_LIT_BY_SHARE_OF_INK = 0.02;

export type FaceSign =
  { kind: 'symbol'; id: SignId; holdMs: number } | { kind: 'text'; text: string; holdMs: number };

export type Shape =
  | { kind: 'line' }
  | { kind: 'sign'; path: ResampledPath }
  | { kind: 'figure'; figure: RestingFigure }
  | { kind: 'blend'; from: Shape; to: Shape; amount: number };

export interface RestingShape {
  key: string;
  shape: Shape;
}

export interface SignTimeline {
  request: FaceSign | null;
  from: Shape;
  to: Shape;
  startedMs: number;
  returnsAtMs: number | null;
  reduced: boolean;
  rest: RestingShape;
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
const FIGURE_SWING: Record<RestingFigure, number> = { listening: 0.72, muted: 1 };
export const RESTING_LINE: RestingShape = { key: 'line', shape: LINE };

export function restingTimeline(rest: RestingShape = RESTING_LINE): SignTimeline {
  return {
    request: null,
    from: rest.shape,
    to: rest.shape,
    startedMs: Number.NEGATIVE_INFINITY,
    returnsAtMs: null,
    reduced: false,
    rest,
  };
}

function easedInOut(at: number): number {
  return at < 0.5 ? 4 * at * at * at : 1 - (-2 * at + 2) ** 3 / 2;
}

function moveDurationMs(reduced: boolean): number {
  return reduced ? FADE_MS : FOLD_MS;
}

function moveAt(elapsedMs: number, reduced: boolean): { progress: number; presence: number } {
  if (reduced) {
    const half = FADE_MS / 2;
    return {
      progress: elapsedMs >= half ? 1 : 0,
      presence: Math.min(Math.abs(elapsedMs - half) / half, 1),
    };
  }
  return { progress: easedInOut(Math.min(Math.max(elapsedMs / FOLD_MS, 0), 1)), presence: 1 };
}

interface Blend {
  from: Shape;
  to: Shape;
  amount: number;
}

function blended({ from, to, amount }: Blend): Shape {
  if (amount >= 1) return to;
  if (amount <= 0) return from;
  return { kind: 'blend', from, to, amount };
}

export function shapeAt(timeline: SignTimeline, nowMs: number): ShapeNow {
  const { progress, presence } = moveAt(nowMs - timeline.startedMs, timeline.reduced);
  const shape = blended({ from: timeline.from, to: timeline.to, amount: progress });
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
    rest: RestingShape;
    pathOf: (sign: FaceSign) => ResampledPath | null;
    nowMs: number;
    reduced: boolean;
  },
): SignTimeline {
  const { request, rest, nowMs, reduced } = options;
  if (request !== timeline.request) {
    const path = request === null ? null : options.pathOf(request);
    if (path === null || request === null) {
      return {
        ...moveTo(timeline, { to: rest.shape, nowMs, reduced }),
        request,
        returnsAtMs: null,
        rest,
      };
    }
    return {
      ...moveTo(timeline, { to: { kind: 'sign', path }, nowMs, reduced }),
      request,
      returnsAtMs: nowMs + moveDurationMs(reduced) + request.holdMs,
      rest,
    };
  }
  if (timeline.returnsAtMs !== null && nowMs >= timeline.returnsAtMs) {
    return {
      request,
      from: timeline.to,
      to: rest.shape,
      startedMs: timeline.returnsAtMs,
      returnsAtMs: null,
      reduced,
      rest,
    };
  }
  if (timeline.returnsAtMs === null && rest.key !== timeline.rest.key) {
    return {
      ...moveTo(timeline, { to: rest.shape, nowMs, reduced }),
      request,
      returnsAtMs: null,
      rest,
    };
  }
  return timeline;
}

export function heldTimeline(
  sign: FaceSign | null,
  options: { path: ResampledPath | null; rest: RestingShape },
): SignTimeline {
  const shape: Shape =
    options.path === null ? options.rest.shape : { kind: 'sign', path: options.path };
  return {
    request: sign,
    from: shape,
    to: shape,
    startedMs: Number.NEGATIVE_INFINITY,
    returnsAtMs: null,
    reduced: false,
    rest: options.rest,
  };
}

function litInBend(ink: number): number {
  const at = Math.min(Math.max(ink / PEN_LIT_BY_SHARE_OF_INK, 0), 1);
  return at * at * (3 - 2 * at);
}

export function resolvedShape(
  shape: Shape,
  options: { canvas: Canvas; time: number },
): ResolvedShape {
  const { canvas } = options;
  if (shape.kind === 'line') return { ...placedLine(canvas), fold: 0 };
  if (shape.kind === 'figure') {
    return { ...placedFigure(shape.figure, canvas), fold: FIGURE_SWING[shape.figure] };
  }
  if (shape.kind === 'sign') {
    return { ...bobbed(placedSign(shape.path, canvas), { ...options, path: shape.path }), fold: 1 };
  }
  const from = resolvedShape(shape.from, options);
  const to = resolvedShape(shape.to, options);
  const points = new Float32Array(PATH_POINTS * 2);
  const ink = new Float32Array(PATH_POINTS);
  const keep = 1 - shape.amount;
  for (let index = 0; index < PATH_POINTS * 2; index += 1) {
    points[index] = (from.points[index] ?? 0) * keep + (to.points[index] ?? 0) * shape.amount;
  }
  const inwardBound = new Float32Array(PATH_POINTS);
  for (let index = 0; index < PATH_POINTS; index += 1) {
    inwardBound[index] =
      (from.inwardBound[index] ?? 0) * keep + (to.inwardBound[index] ?? 0) * shape.amount;
  }
  for (let index = 0; index < PATH_POINTS; index += 1) {
    ink[index] = litInBend((from.ink[index] ?? 0) * keep + (to.ink[index] ?? 0) * shape.amount);
  }
  return {
    points,
    ink,
    seams: touchingSeams(blendedSeams(from.seams, { to: to.seams, amount: shape.amount }), {
      points,
      lastPoint: PATH_POINTS - 1,
      signBox: signBoxOf(canvas),
    }),
    inwardBound,
    fold: from.fold * keep + to.fold * shape.amount,
  };
}
