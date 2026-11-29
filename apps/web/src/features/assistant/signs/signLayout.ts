import { arc, type Point, polyline, type SignPath, type Stroke } from './signPath.ts';
import { PATH_POINTS, type ResampledPath, resampled } from './signResample.ts';

export const SIGN_SHARE_OF_SIDE = 0.66;
const TEXT_SHARE_OF_WIDTH = 0.8;
export const TEXT_SHARE_OF_ELLIPSE = 0.72;
export const TEXT_SHARE_OF_SIDE = 0.5;
const TREMBLE_SHARE = 0.14;
const BOB_SHARE = 0.07;
const BOB_SPEED = 5;
const BOB_STAGGER = 1.1;
const ASLEEP_WIDTH = 0.9;
const ASLEEP_SAG = 0.16;
const ASLEEP_LASH = 0.09;
const ASLEEP_LASH_SPOTS = [-0.62, 0, 0.62];
const LISTENING_LOOP = 0.2;
const MUTED_GAP = 0.13;

export type RestingFigure = 'asleep' | 'listening' | 'muted';

export interface Canvas {
  width: number;
  height: number;
}

export interface PlacedPath {
  points: Float32Array;
  ink: Float32Array;
}

function signBoxOf(canvas: Canvas): number {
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
  return { points, ink };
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
  return { points, ink: path.ink };
}

interface FigureFrame {
  canvas: Canvas;
  box: number;
  middleX: number;
  middleY: number;
}

function asleepStrokes({ box, middleX, middleY }: FigureFrame): Stroke[] {
  const half = (box * ASLEEP_WIDTH) / 2;
  const sag = box * ASLEEP_SAG;
  const radius = (half * half + sag * sag) / (2 * sag);
  const reach = Math.asin(half / radius);
  const center: Point = [middleX, middleY - sag + radius];
  const lash = box * ASLEEP_LASH;
  const lashes = ASLEEP_LASH_SPOTS.map((spot) => {
    const angle = -Math.PI / 2 + spot * reach;
    const direction: Point = [Math.cos(angle), Math.sin(angle)];
    return polyline(
      [center[0] + direction[0] * radius, center[1] + direction[1] * radius],
      [center[0] + direction[0] * (radius + lash), center[1] + direction[1] * (radius + lash)],
    );
  });
  return [arc({ center, radius, from: -Math.PI / 2 - reach, to: -Math.PI / 2 + reach }), ...lashes];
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
  asleep: asleepStrokes,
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

const placedFigures = new Map<string, PlacedPath>();

export function placedFigure(figure: RestingFigure, canvas: Canvas): PlacedPath {
  const key = `${figure}:${String(canvas.width)}x${String(canvas.height)}`;
  const known = placedFigures.get(key);
  if (known !== undefined) return known;
  const path = resampled(figurePath(figure, canvas));
  const placed = { points: path.points, ink: path.ink };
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
  return { points, ink: placed.ink };
}
