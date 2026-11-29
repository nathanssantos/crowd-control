import type { Point, Segment, SignPath, Stroke } from './signPath.ts';
import { FIRST_GLYPH_CODE, ROMAN_SIMPLEX_GLYPHS } from './strokeFontGlyphs.ts';

export const TEXT_LIMIT = 16;

const ORIGIN_CODE = 'R'.charCodeAt(0);
const PEN_UP = ' R';
const CAP_TOP = -12;
const SMALL_TOP = -5;
const BASELINE = 9;
const SMALLEST_HEIGHT = BASELINE - CAP_TOP;
const DOT_EXTENT = 2;
const SHARPEST_SMOOTH_TURN = Math.PI / 3.5;

const ACUTE = '́';
const GRAVE = '̀';
const CIRCUMFLEX = '̂';
const TILDE = '̃';
const CEDILLA = '̧';

interface Glyph {
  advance: number;
  strokes: Point[][];
}

function coordinate(code: string): number {
  return code.charCodeAt(0) - ORIGIN_CODE;
}

export function glyphOf(character: string): Glyph | null {
  const encoded = ROMAN_SIMPLEX_GLYPHS[character.charCodeAt(0) - FIRST_GLYPH_CODE];
  if (encoded === undefined || character.length !== 1) return null;
  const left = coordinate(encoded.charAt(0));
  const right = coordinate(encoded.charAt(1));
  const strokes = encoded
    .slice(2)
    .split(PEN_UP)
    .map((piece) => {
      const points: Point[] = [];
      for (let index = 0; index + 1 < piece.length; index += 2) {
        points.push([coordinate(piece.charAt(index)) - left, coordinate(piece.charAt(index + 1))]);
      }
      return points;
    })
    .filter((points) => points.length > 1);
  return { advance: right - left, strokes };
}

function extentOf(points: readonly Point[]): { width: number; height: number } {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return {
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

function withoutDot(strokes: Point[][]): Point[][] {
  return strokes.filter((points) => {
    const { width, height } = extentOf(points);
    return width > DOT_EXTENT || height > DOT_EXTENT;
  });
}

interface MarkPlace {
  center: number;
  top: number;
}

function markStrokes(mark: string, { center, top }: MarkPlace): Point[][] {
  switch (mark) {
    case ACUTE:
      return [
        [
          [center - 1, top - 3],
          [center + 2, top - 7],
        ],
      ];
    case GRAVE:
      return [
        [
          [center - 2, top - 7],
          [center + 1, top - 3],
        ],
      ];
    case CIRCUMFLEX:
      return [
        [
          [center - 3, top - 3],
          [center, top - 6],
          [center + 3, top - 3],
        ],
      ];
    case TILDE:
      return [
        [
          [center - 4, top - 3],
          [center - 2.5, top - 5],
          [center - 0.5, top - 4.5],
          [center + 1.5, top - 3.5],
          [center + 3, top - 4],
          [center + 4, top - 5.5],
        ],
      ];
    case CEDILLA:
      return [
        [
          [center, BASELINE],
          [center - 0.5, BASELINE + 3],
          [center + 2, BASELINE + 3.5],
          [center + 3, BASELINE + 5.5],
          [center + 1.5, BASELINE + 7.5],
          [center - 2.5, BASELINE + 7.5],
        ],
      ];
    default:
      return [];
  }
}

function composed(character: string): Glyph | null {
  const [base = '', ...marks] = character.normalize('NFD');
  const glyph = glyphOf(base);
  if (glyph === null) return null;
  const known = marks.filter((mark) => markStrokes(mark, { center: 0, top: 0 }).length > 0);
  if (known.length === 0) return glyph;
  const top = base === base.toUpperCase() ? CAP_TOP : SMALL_TOP;
  const center = glyph.advance / 2;
  const strokes = base === 'i' ? withoutDot(glyph.strokes) : glyph.strokes;
  return {
    advance: glyph.advance,
    strokes: [...strokes, ...known.flatMap((mark) => markStrokes(mark, { center, top }))],
  };
}

function middleOf(a: Point, b: Point): Point {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function turnAt([before, at, after]: readonly [Point, Point, Point]): number {
  const incoming = Math.atan2(at[1] - before[1], at[0] - before[0]);
  const outgoing = Math.atan2(after[1] - at[1], after[0] - at[0]);
  const turn = Math.abs(outgoing - incoming) % (Math.PI * 2);
  return turn > Math.PI ? Math.PI * 2 - turn : turn;
}

export function smoothed(points: readonly Point[]): Stroke {
  const [first = [0, 0]] = points;
  const segments: Segment[] = [];
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = points[index - 1] ?? first;
    const at = points[index] ?? first;
    const after = points[index + 1] ?? first;
    if (turnAt([before, at, after]) > SHARPEST_SMOOTH_TURN) {
      segments.push({ kind: 'line', to: at });
      continue;
    }
    segments.push({ kind: 'line', to: middleOf(before, at) });
    segments.push({ kind: 'quadratic', control: at, to: middleOf(at, after) });
  }
  segments.push({ kind: 'line', to: points.at(-1) ?? first });
  return { from: first, segments };
}

export function textPath(text: string): SignPath | null {
  const characters = Array.from(text.trim().normalize('NFC')).slice(0, TEXT_LIMIT);
  const placed: Point[][] = [];
  let cursor = 0;
  for (const character of characters) {
    const glyph = composed(character);
    if (glyph === null) continue;
    for (const points of glyph.strokes) {
      placed.push(points.map(([x, y]) => [x + cursor, y]));
    }
    cursor += glyph.advance;
  }
  if (placed.length === 0) return null;
  const all = placed.flat();
  const xs = all.map((point) => point[0]);
  const ys = all.map((point) => point[1]);
  const middleX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const middleY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const { width, height } = extentOf(all);
  const strokes: Stroke[] = placed.map((points) =>
    smoothed(points.map(([x, y]): Point => [x - middleX, middleY - y])),
  );
  return {
    fit: 'text',
    motion: 'still',
    width: Math.max(width, 1),
    height: Math.max(height, SMALLEST_HEIGHT),
    strokes,
  };
}
