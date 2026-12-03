import { arc, polyline, type SignPath, type Stroke } from './signPath.ts';
import type { Seam } from './pathSeams.ts';
import { PATH_POINTS, type ResampledPath, resampled } from './signResample.ts';

export const SIGN_SHARE_OF_SIDE = 0.66;
const TEXT_SHARE_OF_WIDTH = 0.8;
export const TEXT_SHARE_OF_ELLIPSE = 0.72;
export const TEXT_SHARE_OF_SIDE = 0.5;
const TREMBLE_SHARE = 0.14;
const BOB_SHARE = 0.07;
const BOB_SPEED = 5;
const BOB_STAGGER = 1.1;
const LISTENING_LOOP = 0.2;
const MUTED_GAP = 0.13;

export type RestingFigure = 'listening' | 'muted';

export interface Canvas {
  width: number;
  height: number;
}

export interface PlacedPath {
  points: Float32Array;
  ink: Float32Array;
  seams: readonly Seam[];
  inwardBound: Float32Array;
}

const NO_INWARD_BOUND = new Float32Array(PATH_POINTS);
const LOOP_INWARD_SHARE_OF_RADIUS = 0.6;
const LOOP_INWARD_TAPER_SHARE = 0.12;

export function signBoxOf(canvas: Canvas): number {
  return Math.min(canvas.width, canvas.height) * SIGN_SHARE_OF_SIDE;
}

export function trembleOf(canvas: Canvas): number {
  return (signBoxOf(canvas) / 2) * TREMBLE_SHARE;
}

export function placedLine(canvas: Canvas): PlacedPath {
  const points = new Float32Array(PATH_POINTS * 2);
  const ink = new Float32Array(PATH_POINTS);
  for (let index = 0; index < PATH_POINTS; index += 1) {
    points[index * 2] = (index / (PATH_POINTS - 1)) * canvas.width;
    points[index * 2 + 1] = canvas.height / 2;
    ink[index] = index < PATH_POINTS - 1 ? 1 : 0;
  }
  return { points, ink, seams: [], inwardBound: NO_INWARD_BOUND };
}

function insideEllipse(path: ResampledPath, canvas: Canvas): number {
  const across = path.width / (canvas.width * TEXT_SHARE_OF_ELLIPSE);
  const down = path.height / (canvas.height * TEXT_SHARE_OF_ELLIPSE);
  return 1 / Math.hypot(across, down);
}

export function placedSign(path: ResampledPath, canvas: Canvas): PlacedPath {
  const side = Math.min(canvas.width, canvas.height);
  const tallest = path.fit === 'text' ? side * TEXT_SHARE_OF_SIDE : signBoxOf(canvas);
  const scale = Math.min(
    tallest / path.height,
    (canvas.width * TEXT_SHARE_OF_WIDTH) / path.width,
    path.fit === 'text' ? insideEllipse(path, canvas) : Number.POSITIVE_INFINITY,
  );
  const points = new Float32Array(PATH_POINTS * 2);
  for (let index = 0; index < PATH_POINTS; index += 1) {
    points[index * 2] = canvas.width / 2 + (path.points[index * 2] ?? 0) * scale;
    points[index * 2 + 1] = canvas.height / 2 + (path.points[index * 2 + 1] ?? 0) * scale;
  }
  return { points, ink: path.ink, seams: path.seams, inwardBound: NO_INWARD_BOUND };
}

interface FigureFrame {
  canvas: Canvas;
  box: number;
  middleX: number;
  middleY: number;
}

function listeningStrokes({ canvas, box, middleX, middleY }: FigureFrame): Stroke[] {
  const radius = box * LISTENING_LOOP;
  const loop = arc({
    center: [middleX, middleY + radius],
    radius,
    from: -Math.PI / 2,
    to: Math.PI * 1.5,
  });
  return [
    {
      from: [0, middleY],
      segments: [
        { kind: 'line', to: [middleX, middleY] },
        ...loop.segments,
        { kind: 'line', to: [canvas.width, middleY] },
      ],
      loop: { leavesAfter: 1, returnsAfter: 1 + loop.segments.length },
    },
  ];
}

function mutedStrokes({ canvas, box, middleX, middleY }: FigureFrame): Stroke[] {
  const gap = box * MUTED_GAP;
  return [
    polyline([0, middleY], [middleX - gap, middleY]),
    polyline([middleX + gap, middleY], [canvas.width, middleY]),
  ];
}

const FIGURE_STROKES: Record<RestingFigure, (frame: FigureFrame) => Stroke[]> = {
  listening: listeningStrokes,
  muted: mutedStrokes,
};

function figurePath(figure: RestingFigure, canvas: Canvas): SignPath {
  const strokes = FIGURE_STROKES[figure]({
    canvas,
    box: signBoxOf(canvas),
    middleX: canvas.width / 2,
    middleY: canvas.height / 2,
  });
  return { fit: 'symbol', motion: 'still', width: canvas.width, height: canvas.height, strokes };
}

function spotOf(points: Float32Array, index: number): readonly [number, number] {
  return [points[index * 2] ?? 0, points[index * 2 + 1] ?? 0];
}

function inwardBoundOf({ points, seams }: ResampledPath): Float32Array {
  const bound = new Float32Array(PATH_POINTS);
  const lastPoint = PATH_POINTS - 1;
  for (const seam of seams) {
    const first = Math.ceil(seam.opens * lastPoint);
    const last = Math.floor(seam.closes * lastPoint);
    let centerX = 0;
    let centerY = 0;
    for (let index = first; index <= last; index += 1) {
      const [x, y] = spotOf(points, index);
      centerX += x / (last - first + 1);
      centerY += y / (last - first + 1);
    }
    let radius = 0;
    for (let index = first; index <= last; index += 1) {
      const [x, y] = spotOf(points, index);
      radius += Math.hypot(x - centerX, y - centerY) / (last - first + 1);
    }
    for (let index = first; index <= last; index += 1) {
      const [x, y] = spotOf(points, index);
      const [beforeX, beforeY] = spotOf(points, Math.max(index - 1, first));
      const [afterX, afterY] = spotOf(points, Math.min(index + 1, last));
      const turn = (afterX - beforeX) * (centerY - y) - (afterY - beforeY) * (centerX - x);
      const fromEnd = Math.min(index - first, last - index) / (last - first);
      const taper = Math.min(fromEnd / LOOP_INWARD_TAPER_SHARE, 1);
      bound[index] =
        (Math.sign(turn) * taper * taper * (3 - 2 * taper)) /
        (radius * LOOP_INWARD_SHARE_OF_RADIUS);
    }
  }
  return bound;
}

const placedFigures = new Map<string, PlacedPath>();

export function placedFigure(figure: RestingFigure, canvas: Canvas): PlacedPath {
  const key = `${figure}:${String(canvas.width)}x${String(canvas.height)}`;
  const known = placedFigures.get(key);
  if (known !== undefined) return known;
  const path = resampled(figurePath(figure, canvas));
  const placed = {
    points: path.points,
    ink: path.ink,
    seams: path.seams,
    inwardBound: inwardBoundOf(path),
  };
  placedFigures.set(key, placed);
  return placed;
}

export interface Bobbing {
  path: ResampledPath;
  canvas: Canvas;
  time: number;
}

export function bobbed(placed: PlacedPath, { path, canvas, time }: Bobbing): PlacedPath {
  if (path.motion !== 'bob') return placed;
  const lift = signBoxOf(canvas) * BOB_SHARE;
  const points = placed.points.slice();
  for (let index = 0; index < PATH_POINTS; index += 1) {
    const stroke = path.strokeOf[index] ?? 0;
    points[index * 2 + 1] =
      (points[index * 2 + 1] ?? 0) + lift * Math.sin(time * BOB_SPEED - stroke * BOB_STAGGER);
  }
  return { points, ink: placed.ink, seams: placed.seams, inwardBound: placed.inwardBound };
}
