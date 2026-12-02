import { SEAM_RISE_SHARE_OF_LOOP, type Seam } from './pathSeams.ts';
import type { Point, Segment, SignFit, SignMotion, SignPath, Stroke } from './signPath.ts';

export const PATH_POINTS = 256;
const PIECES_PER_CURVE = 24;
const SMALLEST_STROKE_POINTS = 2;

export interface ResampledPath {
  fit: SignFit;
  motion: SignMotion;
  strokeOf: Uint8Array;
  width: number;
  height: number;
  points: Float32Array;
  ink: Float32Array;
  seams: Seam[];
}

interface SegmentFrom {
  from: Point;
  segment: Segment;
}

function onSegment({ from, segment }: SegmentFrom, at: number): Point {
  const rest = 1 - at;
  if (segment.kind === 'line') {
    return [from[0] + (segment.to[0] - from[0]) * at, from[1] + (segment.to[1] - from[1]) * at];
  }
  if (segment.kind === 'quadratic') {
    const { control, to } = segment;
    return [
      rest * rest * from[0] + 2 * rest * at * control[0] + at * at * to[0],
      rest * rest * from[1] + 2 * rest * at * control[1] + at * at * to[1],
    ];
  }
  const { first, second, to } = segment;
  const a = rest * rest * rest;
  const b = 3 * rest * rest * at;
  const c = 3 * rest * at * at;
  const d = at * at * at;
  return [
    a * from[0] + b * first[0] + c * second[0] + d * to[0],
    a * from[1] + b * first[1] + c * second[1] + d * to[1],
  ];
}

export function flattened(stroke: Stroke): Point[] {
  const points: Point[] = [stroke.from];
  let from = stroke.from;
  for (const segment of stroke.segments) {
    const pieces = segment.kind === 'line' ? 1 : PIECES_PER_CURVE;
    for (let piece = 1; piece <= pieces; piece += 1) {
      points.push(onSegment({ from, segment }, piece / pieces));
    }
    from = segment.to;
  }
  return points;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function lengthOf(points: readonly Point[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += distance(points[index - 1] ?? points[0] ?? [0, 0], points[index] ?? [0, 0]);
  }
  return total;
}

export function pointBudget(lengths: readonly number[], budget: number): number[] {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const spare = budget - SMALLEST_STROKE_POINTS * lengths.length;
  if (spare < 0) throw new Error(`a sign of ${String(lengths.length)} strokes does not fit`);
  const wanted = lengths.map((length) => (total === 0 ? 0 : (spare * length) / total));
  const shares = wanted.map((share) => Math.floor(share));
  let left = spare - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = wanted
    .map((share, index) => ({ index, remainder: share - Math.floor(share) }))
    .sort((a, b) => b.remainder - a.remainder);
  for (const { index } of byRemainder) {
    if (left === 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    left -= 1;
  }
  return shares.map((share) => share + SMALLEST_STROKE_POINTS);
}

function evenlyAlong(points: readonly Point[], count: number): Point[] {
  const total = lengthOf(points);
  const first = points[0] ?? [0, 0];
  if (total === 0) return Array.from({ length: count }, () => first);
  const spots: Point[] = [];
  let walked = 0;
  let index = 1;
  for (let spot = 0; spot < count; spot += 1) {
    const wanted = (total * spot) / (count - 1);
    while (index < points.length - 1) {
      const step = distance(points[index - 1] ?? first, points[index] ?? first);
      if (walked + step >= wanted) break;
      walked += step;
      index += 1;
    }
    const from = points[index - 1] ?? first;
    const to = points[index] ?? first;
    const step = distance(from, to);
    const at = step === 0 ? 0 : Math.min(Math.max((wanted - walked) / step, 0), 1);
    spots.push([from[0] + (to[0] - from[0]) * at, from[1] + (to[1] - from[1]) * at]);
  }
  return spots;
}

function lengthUpTo(stroke: Stroke, segments: number): number {
  return lengthOf(flattened({ from: stroke.from, segments: stroke.segments.slice(0, segments) }));
}

interface PlacedStroke {
  stroke: Stroke;
  firstPoint: number;
  pointCount: number;
  budget: number;
}

function seamOf({ stroke, firstPoint, pointCount, budget }: PlacedStroke): Seam | null {
  if (stroke.loop === undefined) return null;
  const total = lengthUpTo(stroke, stroke.segments.length);
  if (total === 0) return null;
  const coordinateAt = (length: number) =>
    (firstPoint + (length / total) * (pointCount - 1)) / (budget - 1);
  const leaves = lengthUpTo(stroke, stroke.loop.leavesAfter);
  const returns = lengthUpTo(stroke, stroke.loop.returnsAfter);
  const goesOn = stroke.loop.returnsAfter < stroke.segments.length;
  return {
    opens: coordinateAt(leaves),
    closes: coordinateAt(returns),
    settles: goesOn
      ? coordinateAt(Math.min(total, returns + (returns - leaves) * SEAM_RISE_SHARE_OF_LOOP))
      : (firstPoint + pointCount) / (budget - 1),
    strength: 1,
  };
}

export function resampled(path: SignPath, budget = PATH_POINTS): ResampledPath {
  const strokes = path.strokes.map(flattened);
  const counts = pointBudget(strokes.map(lengthOf), budget);
  const points = new Float32Array(budget * 2);
  const ink = new Float32Array(budget);
  const strokeOf = new Uint8Array(budget);
  const seams: Seam[] = [];
  let cursor = 0;
  strokes.forEach((stroke, strokeIndex) => {
    const pointCount = counts[strokeIndex] ?? SMALLEST_STROKE_POINTS;
    const source = path.strokes[strokeIndex];
    const seam =
      source === undefined
        ? null
        : seamOf({ stroke: source, firstPoint: cursor, pointCount, budget });
    if (seam !== null) seams.push(seam);
    const spots = evenlyAlong(stroke, pointCount);
    spots.forEach((spot, spotIndex) => {
      points[cursor * 2] = spot[0];
      points[cursor * 2 + 1] = spot[1];
      ink[cursor] = spotIndex < spots.length - 1 ? 1 : 0;
      strokeOf[cursor] = strokeIndex;
      cursor += 1;
    });
  });
  return {
    fit: path.fit,
    motion: path.motion,
    strokeOf,
    width: path.width,
    height: path.height,
    points,
    ink,
    seams,
  };
}
