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

const SMOOTH_CLOSE = 0.999;

function between(a: Point, b: Point): Point {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function halves(from: Point, segment: Segment): [Segment, Segment] {
  if (segment.kind === 'line') {
    const middle = between(from, segment.to);
    return [
      { kind: 'line', to: middle },
      { kind: 'line', to: segment.to },
    ];
  }
  if (segment.kind === 'quadratic') {
    const first = between(from, segment.control);
    const second = between(segment.control, segment.to);
    const middle = between(first, second);
    return [
      { kind: 'quadratic', control: first, to: middle },
      { kind: 'quadratic', control: second, to: segment.to },
    ];
  }
  const ab = between(from, segment.first);
  const bc = between(segment.first, segment.second);
  const cd = between(segment.second, segment.to);
  const abc = between(ab, bc);
  const bcd = between(bc, cd);
  const middle = between(abc, bcd);
  return [
    { kind: 'cubic', first: ab, second: abc, to: middle },
    { kind: 'cubic', first: bcd, second: cd, to: segment.to },
  ];
}

function headingOf(from: Point, to: Point): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
}

function firstControlOf(segment: Segment): Point {
  if (segment.kind === 'line') return segment.to;
  if (segment.kind === 'quadratic') return segment.control;
  return segment.first;
}

function lastControlOf(segment: Segment, before: Point): Point {
  if (segment.kind === 'line') return before;
  if (segment.kind === 'quadratic') return segment.control;
  return segment.second;
}

function leavingHeading(stroke: Stroke): Point {
  const [segment] = stroke.segments;
  return segment === undefined ? [0, 0] : headingOf(stroke.from, firstControlOf(segment));
}

function returningHeading(stroke: Stroke): Point {
  const last = stroke.segments.at(-1);
  if (last === undefined) return [0, 0];
  const before = stroke.segments.at(-2)?.to ?? stroke.from;
  return headingOf(lastControlOf(last, before), last.to);
}

function closesSmoothly(stroke: Stroke): boolean {
  const [leaving, returning] = [leavingHeading(stroke), returningHeading(stroke)];
  return leaving[0] * returning[0] + leaving[1] * returning[1] >= SMOOTH_CLOSE;
}

function startingMidway(stroke: Stroke): Stroke {
  const [first, ...rest] = stroke.segments;
  if (first === undefined) return stroke;
  const [toMiddle, fromMiddle] = halves(stroke.from, first);
  return { from: toMiddle.to, segments: [fromMiddle, ...rest, toMiddle] };
}

export function looped(stroke: Stroke): Stroke {
  const closed = closesSmoothly(stroke) ? stroke : startingMidway(stroke);
  return { ...closed, loop: { leavesAfter: 0, returnsAfter: closed.segments.length } };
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
