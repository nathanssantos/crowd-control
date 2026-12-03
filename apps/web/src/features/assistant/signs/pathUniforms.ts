import { type Seam, seamUniformsOf } from './pathSeams.ts';
import { type Canvas, trembleOf } from './signLayout.ts';
import { PATH_POINTS } from './signResample.ts';

export const CHUNK_POINTS = 8;
export const PATH_CHUNKS = PATH_POINTS / CHUNK_POINTS;
export const GLOW_REACH_PX = 120;
export const COLUMNS_PER_PIXEL = 2;
export const LONG_SEGMENT_SHARE = 1.5;
const LIFTED_SEGMENT_SHARE_OF_MIDDLE = 3;
export const STROKE_STEP = 4;
const LARGEST_INWARD_BOUND = STROKE_STEP / 2 - 0.5;
const FARTHEST_NEIGHBOR_PX = 9;
const LERP_SPARE_TEXELS = 2;
const WAVE_REACH = 1;

export interface Drawing {
  points: Float32Array;
  ink: Float32Array;
  seams: readonly Seam[];
  inwardBound: Float32Array;
  fold: number;
  presence: number;
  calm: number;
}

export interface PathUniforms {
  path: Float32Array;
  chunks: Float32Array;
  seams: Float32Array;
  span: number;
  amplitude: number;
  cutoff: number;
}

export interface ColumnLayout {
  margin: number;
  span: number;
  texels: number;
}

export function columnLayoutOf(spanPx: number, lineUnit: number): ColumnLayout {
  const margin = Math.ceil(FARTHEST_NEIGHBOR_PX * lineUnit * COLUMNS_PER_PIXEL) + LERP_SPARE_TEXELS;
  const span = spanPx * COLUMNS_PER_PIXEL;
  return { margin, span, texels: Math.ceil(span) + margin * 2 };
}

function segmentLengthOf(drawing: Drawing, index: number): number {
  const dx = (drawing.points[index * 2 + 2] ?? 0) - (drawing.points[index * 2] ?? 0);
  const dy = (drawing.points[index * 2 + 3] ?? 0) - (drawing.points[index * 2 + 1] ?? 0);
  return Math.hypot(dx, dy);
}

function inkedSpacing(drawing: Drawing): number | null {
  const inked: number[] = [];
  for (let index = 0; index < PATH_POINTS - 1; index += 1) {
    if ((drawing.ink[index] ?? 0) > 0) inked.push(segmentLengthOf(drawing, index));
  }
  const middle = [...inked].sort((a, b) => a - b)[Math.floor(inked.length / 2)] ?? 0;
  let length = 0;
  let weight = 0;
  for (let index = 0; index < PATH_POINTS - 1; index += 1) {
    const ink = drawing.ink[index] ?? 0;
    const segment = segmentLengthOf(drawing, index);
    if (segment > middle * LIFTED_SEGMENT_SHARE_OF_MIDDLE) continue;
    length += segment * ink;
    weight += ink;
  }
  return weight === 0 || length === 0 ? null : length / weight;
}

function evenlyInked(
  drawing: Drawing,
  { first, last, spacing }: { first: number; last: number; spacing: number | null },
): boolean {
  if (spacing === null) return false;
  for (let index = first; index < last; index += 1) {
    if ((drawing.ink[index] ?? 0) < 1) return false;
    const dx = (drawing.points[index * 2 + 2] ?? 0) - (drawing.points[index * 2] ?? 0);
    const dy = (drawing.points[index * 2 + 3] ?? 0) - (drawing.points[index * 2 + 1] ?? 0);
    if (Math.hypot(dx, dy) > spacing * LONG_SEGMENT_SHARE) return false;
  }
  return true;
}

function strokesOf(drawing: Drawing): Uint16Array {
  const strokes = new Uint16Array(PATH_POINTS);
  for (let index = 1; index < PATH_POINTS; index += 1) {
    const lifted = (drawing.ink[index - 1] ?? 0) < 1;
    strokes[index] = (strokes[index - 1] ?? 0) + (lifted ? 1 : 0);
  }
  return strokes;
}

function chunksOf(
  drawing: Drawing,
  { spacing, strokes }: { spacing: number | null; strokes: Uint16Array },
): Float32Array {
  const { points } = drawing;
  const chunks = new Float32Array(PATH_CHUNKS * 4);
  for (let chunk = 0; chunk < PATH_CHUNKS; chunk += 1) {
    const first = chunk * CHUNK_POINTS;
    const last = Math.min(first + CHUNK_POINTS, PATH_POINTS - 1);
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.POSITIVE_INFINITY;
    let top = Number.NEGATIVE_INFINITY;
    for (let index = first; index <= last; index += 1) {
      const x = points[index * 2] ?? 0;
      const y = points[index * 2 + 1] ?? 0;
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    const centerX = (left + right) / 2;
    const centerY = (bottom + top) / 2;
    let radius = 0;
    for (let index = first; index <= last; index += 1) {
      radius = Math.max(
        radius,
        Math.hypot((points[index * 2] ?? 0) - centerX, (points[index * 2 + 1] ?? 0) - centerY),
      );
    }
    chunks[chunk * 4] = centerX;
    chunks[chunk * 4 + 1] = centerY;
    chunks[chunk * 4 + 2] = radius;
    chunks[chunk * 4 + 3] = evenlyInked(drawing, { first, last, spacing })
      ? (strokes[first] ?? 0)
      : -1;
  }
  return chunks;
}

export function pathUniformsOf(
  drawing: Drawing,
  canvas: Canvas & { lineUnit: number },
): PathUniforms {
  const path = new Float32Array(PATH_POINTS * 4);
  for (let index = 0; index < PATH_POINTS; index += 1) {
    path[index * 4] = drawing.points[index * 2] ?? 0;
    path[index * 4 + 1] = drawing.points[index * 2 + 1] ?? 0;
    path[index * 4 + 2] = drawing.ink[index] ?? 0;
  }
  const strokes = strokesOf(drawing);
  for (let index = 0; index < PATH_POINTS; index += 1) {
    const bound = Math.min(
      Math.max(drawing.inwardBound[index] ?? 0, -LARGEST_INWARD_BOUND),
      LARGEST_INWARD_BOUND,
    );
    path[index * 4 + 3] = (strokes[index] ?? 0) * STROKE_STEP + bound;
  }
  const spacing = inkedSpacing(drawing);
  const middle = canvas.height / 2;
  const amplitude = middle + (trembleOf(canvas) * drawing.calm - middle) * drawing.fold;
  return {
    path,
    chunks: chunksOf(drawing, { spacing, strokes }),
    seams: seamUniformsOf(drawing.seams),
    span: spacing === null ? canvas.width : spacing * (PATH_POINTS - 1),
    amplitude,
    cutoff: amplitude * WAVE_REACH + GLOW_REACH_PX * canvas.lineUnit,
  };
}
