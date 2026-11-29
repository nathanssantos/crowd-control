import { PATH_POINTS, type ResampledPath } from './signResample.ts';

export const SIGN_SHARE_OF_SIDE = 0.66;
export const TEXT_SHARE_OF_WIDTH = 0.8;
export const TEXT_SHARE_OF_ELLIPSE = 0.72;
export const TEXT_SHARE_OF_SIDE = 0.5;
export const TREMBLE_SHARE = 0.14;

export interface Canvas {
  width: number;
  height: number;
}

export interface PlacedPath {
  points: Float32Array;
  ink: Float32Array;
}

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
