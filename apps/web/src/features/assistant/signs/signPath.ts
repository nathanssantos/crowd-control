export type Point = readonly [number, number];

export type Segment =
  | { kind: 'line'; to: Point }
  | { kind: 'quadratic'; control: Point; to: Point }
  | { kind: 'cubic'; first: Point; second: Point; to: Point };

export interface StrokeLoop {
  leavesAfter: number;
  returnsAfter: number;
}

export interface Stroke {
  from: Point;
  segments: readonly Segment[];
  loop?: StrokeLoop;
}

export type SignFit = 'symbol' | 'text';
export type SignMotion = 'still' | 'bob';

export interface SignPath {
  fit: SignFit;
  motion: SignMotion;
  width: number;
  height: number;
  strokes: readonly Stroke[];
}

const SIGN_BOX = 2;
const ARC_PIECES_PER_TURN = 8;
const FULL_TURN = Math.PI * 2;

export function looped(stroke: Stroke): Stroke {
  return { ...stroke, loop: { leavesAfter: 0, returnsAfter: stroke.segments.length } };
}

export function polyline(...points: readonly Point[]): Stroke {
  const [from = [0, 0], ...rest] = points;
  return { from, segments: rest.map((to) => ({ kind: 'line', to })) };
}

export function closedPolyline(...points: readonly Point[]): Stroke {
  const [first] = points;
  return first === undefined ? polyline() : looped(polyline(...points, first));
}

interface Circle {
  center: Point;
  radius: number;
}

function onCircle({ center, radius }: Circle, angle: number): Point {
  return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];
}

export function arcSegments(options: {
  center: Point;
  radius: number;
  from: number;
  to: number;
}): Segment[] {
  const { center, radius, from, to } = options;
  const sweep = to - from;
  const pieces = Math.max(1, Math.ceil((Math.abs(sweep) / FULL_TURN) * ARC_PIECES_PER_TURN));
  const step = sweep / pieces;
  const handle = (4 / 3) * Math.tan(step / 4) * radius;
  const segments: Segment[] = [];
  for (let index = 0; index < pieces; index += 1) {
    const start = from + step * index;
    const end = start + step;
    const startPoint = onCircle({ center, radius }, start);
    const endPoint = onCircle({ center, radius }, end);
    segments.push({
      kind: 'cubic',
      first: [startPoint[0] - handle * Math.sin(start), startPoint[1] + handle * Math.cos(start)],
      second: [endPoint[0] + handle * Math.sin(end), endPoint[1] - handle * Math.cos(end)],
      to: endPoint,
    });
  }
  return segments;
}

export function arc(options: { center: Point; radius: number; from: number; to: number }): Stroke {
  return {
    from: onCircle(options, options.from),
    segments: arcSegments(options),
  };
}

export function circle(center: Point, radius: number): Stroke {
  return looped(arc({ center, radius, from: Math.PI / 2, to: Math.PI / 2 + FULL_TURN }));
}

export function bobbing(path: SignPath): SignPath {
  return { ...path, motion: 'bob' };
}

export function sign(...strokes: readonly Stroke[]): SignPath {
  return { fit: 'symbol', motion: 'still', width: SIGN_BOX, height: SIGN_BOX, strokes };
}
