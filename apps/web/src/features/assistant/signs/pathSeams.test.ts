import { describe, expect, it } from 'vitest';
import {
  blendedSeams,
  neighborsAround,
  MOST_SEAMS,
  type Seam,
  seamedValue,
  seamUniformsOf,
  SEAM_GONE_BEYOND_SHARE_OF_SIGN,
  SEAM_WHOLE_WITHIN_SHARE_OF_SIGN,
  seamWeightAt,
  touchingSeams,
} from './pathSeams.ts';
import { pathUniformsOf } from './pathUniforms.ts';
import { type Canvas, type PlacedPath, placedFigure, placedSign } from './signLayout.ts';
import { SIGN_IDS, SIGNS } from './signLibrary.ts';
import { flattened, PATH_POINTS, resampled } from './signResample.ts';

const TAB = { width: 1104, height: 288 };
const COMPACT = { width: 336, height: 336 };
const LISTENING_SWING = 0.72;
const HEARD_TIMES = [0.3, 1.3, 2.5, 4.1];
const LAST_POINT = PATH_POINTS - 1;
const ENDS_MEET_PX = 0.5;
const ENDS_APART_WITHOUT_SEAMS_PX = 2;
const LARGEST_TURN_AT_A_JOIN = (10 * Math.PI) / 180;

type Wave = (x: number) => number;

const SAME_SPOT = 1e-9;

function sameSpot(a: readonly [number, number], b: readonly [number, number]): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < SAME_SPOT;
}

function heardWave(time: number): Wave {
  return (x) =>
    Math.sin(Math.PI * Math.min(Math.max(x, 0), 1)) ** 1.5 *
    0.67 *
    (0.55 * Math.sin(x * 11 + time * 3.2) +
      0.3 * Math.sin(x * 23 - time * 4.6 + 1.3) +
      0.15 * Math.sin(x * 43 + time * 7.4));
}

interface Spot {
  x: number;
  y: number;
}

function pointAt(points: Float32Array, index: number): Spot {
  return { x: points[index * 2] ?? 0, y: points[index * 2 + 1] ?? 0 };
}

interface Branch {
  placed: PlacedPath;
  coordinate: number;
  arriving: boolean;
}

function segmentOf({ coordinate, arriving }: Branch): { from: number; along: number } {
  const index = coordinate * LAST_POINT;
  const from = arriving ? Math.ceil(index - 1e-6) - 1 : Math.floor(index + 1e-6);
  const clamped = Math.min(Math.max(from, 0), LAST_POINT - 1);
  return { from: clamped, along: index - clamped };
}

function headingOf(branch: Branch): Spot {
  const { from } = segmentOf(branch);
  const a = pointAt(branch.placed.points, from);
  const b = pointAt(branch.placed.points, from + 1);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

function displacedAt(
  branch: Branch,
  lift: { wave: Wave; seams: readonly Seam[]; amplitude: number },
) {
  const { from, along } = segmentOf(branch);
  const a = pointAt(branch.placed.points, from);
  const b = pointAt(branch.placed.points, from + 1);
  const heading = headingOf(branch);
  const height =
    seamedValue(lift.wave, { seams: lift.seams, x: branch.coordinate }) * lift.amplitude;
  return {
    x: a.x + (b.x - a.x) * along - heading.y * height,
    y: a.y + (b.y - a.y) * along + heading.x * height,
  };
}

interface Look {
  name: string;
  canvas: Canvas;
  placed: PlacedPath;
  fold: number;
}

function looksWithLoops(): Look[] {
  return [TAB, COMPACT].flatMap((canvas) => [
    {
      name: `listening ${String(canvas.width)}`,
      canvas,
      placed: placedFigure('listening', canvas),
      fold: LISTENING_SWING,
    },
    {
      name: `thinking ${String(canvas.width)}`,
      canvas,
      placed: placedSign(resampled(SIGNS.thinking), canvas),
      fold: 1,
    },
  ]);
}

function amplitudeOf({ placed, canvas, fold }: Look): number {
  return pathUniformsOf({ ...placed, fold, presence: 1, calm: 1 }, { ...canvas, lineUnit: 2 })
    .amplitude;
}

function gapAtSeam(
  look: Look,
  seam: Seam,
  { wave, seams }: { wave: Wave; seams: readonly Seam[] },
) {
  const lift = { wave, seams, amplitude: amplitudeOf(look) };
  const leaving = displacedAt(
    { placed: look.placed, coordinate: seam.opens, arriving: false },
    lift,
  );
  const back = displacedAt({ placed: look.placed, coordinate: seam.closes, arriving: true }, lift);
  return Math.hypot(back.x - leaving.x, back.y - leaving.y);
}

function spacingOf({ points, ink }: PlacedPath): number {
  let length = 0;
  let inked = 0;
  for (let index = 0; index < LAST_POINT; index += 1) {
    if ((ink[index] ?? 0) === 0) continue;
    const from = pointAt(points, index);
    const to = pointAt(points, index + 1);
    length += Math.hypot(to.x - from.x, to.y - from.y);
    inked += 1;
  }
  return length / inked;
}

function turnBetween(a: Spot, b: Spot): number {
  return Math.acos(Math.min(Math.max(a.x * b.x + a.y * b.y, -1), 1));
}

describe('the seams of a stroke that comes back to where it was', () => {
  it('every stroke in the library that comes back to its start declares that loop', () => {
    const undeclared = SIGN_IDS.flatMap((id) =>
      SIGNS[id].strokes.flatMap((stroke, index) => {
        const returns = stroke.segments.findLastIndex((segment) =>
          sameSpot(segment.to, stroke.from),
        );
        const wanted = returns < 0 ? undefined : { leavesAfter: 0, returnsAfter: returns + 1 };
        return JSON.stringify(stroke.loop) === JSON.stringify(wanted)
          ? []
          : [`${id} ${String(index)}`];
      }),
    );
    expect(undeclared).toEqual([]);
    expect(resampled(SIGNS.thinking).seams).toHaveLength(3);
    expect(resampled(SIGNS.wink).seams).toHaveLength(2);
    expect(placedFigure('listening', TAB).seams).toHaveLength(1);
    expect(placedFigure('muted', TAB).seams).toHaveLength(0);
  });

  it('a closed stroke closes on a smooth stretch, never on a corner', () => {
    const cornered = SIGN_IDS.flatMap((id) =>
      SIGNS[id].strokes
        .filter((stroke) => stroke.loop?.returnsAfter === stroke.segments.length)
        .flatMap((stroke) => {
          const points = flattened(stroke);
          const [start, second] = [points[0], points[1]];
          const [beforeEnd, end] = [points.at(-2), points.at(-1)];
          if (!start || !second || !beforeEnd || !end) return [id];
          const leaving = Math.atan2(second[1] - start[1], second[0] - start[0]);
          const returning = Math.atan2(end[1] - beforeEnd[1], end[0] - beforeEnd[0]);
          const turn = Math.abs(
            Math.atan2(Math.sin(leaving - returning), Math.cos(leaving - returning)),
          );
          return turn < LARGEST_TURN_AT_A_JOIN ? [] : [id];
        }),
    );
    expect(cornered).toEqual([]);
  });

  it('a sign holds no more seams than the face can draw, even bending into another', () => {
    const counts = SIGN_IDS.map((id) => resampled(SIGNS[id]).seams.length).sort((a, b) => b - a);
    expect((counts[0] ?? 0) + (counts[1] ?? 0)).toBeLessThanOrEqual(MOST_SEAMS);
  });

  it('every loop comes back to the point it left, heading the same way', () => {
    const joins = looksWithLoops().flatMap((look) =>
      look.placed.seams.map((seam) => {
        const leaves = { placed: look.placed, coordinate: seam.opens, arriving: false };
        const returns = { placed: look.placed, coordinate: seam.closes, arriving: true };
        return {
          look: look.name,
          meets: gapAtSeam(look, seam, { wave: () => 0, seams: [] }) < ENDS_MEET_PX,
          sameHeading: turnBetween(headingOf(leaves), headingOf(returns)) < LARGEST_TURN_AT_A_JOIN,
        };
      }),
    );
    expect(joins).toHaveLength(8);
    expect(joins.filter((join) => !join.meets || !join.sameHeading)).toEqual([]);
  });

  it('every closing sign comes back to the same spot and lifts both ends to the same height', () => {
    const wrong = SIGN_IDS.flatMap((id) => {
      const look = {
        name: id,
        canvas: TAB,
        placed: placedSign(resampled(SIGNS[id]), TAB),
        fold: 1,
      };
      return look.placed.seams.flatMap((seam) => {
        const spotGap = gapAtSeam(look, seam, { wave: () => 0, seams: [] });
        const heights = HEARD_TIMES.map((time) => {
          const height = (x: number) =>
            seamedValue(heardWave(time), { seams: look.placed.seams, x });
          return Math.abs(height(seam.closes) - height(seam.opens)) * amplitudeOf(look);
        });
        const liftGap = Math.max(...heights);
        const meets = spotGap < spacingOf(look.placed) && liftGap < ENDS_MEET_PX;
        return meets ? [] : [{ id, spotGap, liftGap }];
      });
    });
    expect(wrong).toEqual([]);
  });

  it('the moving line meets itself where the loop closes, at every moment', () => {
    const looks = looksWithLoops();
    expect(looks.filter((look) => look.placed.seams.length === 0).map((look) => look.name)).toEqual(
      [],
    );
    const apart = looks.flatMap((look) =>
      HEARD_TIMES.flatMap((time) =>
        look.placed.seams
          .map((seam) => ({
            look: look.name,
            time,
            gap: gapAtSeam(look, seam, { wave: heardWave(time), seams: look.placed.seams }),
          }))
          .filter(({ gap }) => gap >= ENDS_MEET_PX),
      ),
    );
    expect(apart).toEqual([]);
  });

  it('without the seams the same wave leaves the two ends apart', () => {
    const together = looksWithLoops()
      .map((look) => ({
        look: look.name,
        widest: Math.max(
          ...HEARD_TIMES.flatMap((time) =>
            look.placed.seams.map((seam) =>
              gapAtSeam(look, seam, { wave: heardWave(time), seams: [] }),
            ),
          ),
        ),
      }))
      .filter(({ widest }) => widest <= ENDS_APART_WITHOUT_SEAMS_PX);
    expect(together).toEqual([]);
  });

  it('the line after a loop keeps its own wave once it settles', () => {
    const [seam] = placedFigure('listening', TAB).seams;
    if (seam === undefined) throw new Error('the listening figure has no seam');
    const wave = heardWave(1.3);
    const settled = seam.settles + 0.01;
    expect(seamedValue(wave, { seams: [seam], x: settled })).toBe(wave(settled));
    expect(seamWeightAt(seam, seam.closes)).toBe(1);
  });
});

describe('the weight of a seam', () => {
  const seam: Seam = { opens: 0.2, closes: 0.4, settles: 0.5, strength: 1 };

  it('rises over the second half of the loop, holds at the return and fades after it', () => {
    expect(seamWeightAt(seam, 0.25)).toBe(0);
    expect(seamWeightAt(seam, 0.3)).toBe(0);
    expect(seamWeightAt(seam, 0.35)).toBeCloseTo(0.5);
    expect(seamWeightAt(seam, 0.4)).toBe(1);
    expect(seamWeightAt(seam, 0.45)).toBeCloseTo(0.5);
    expect(seamWeightAt(seam, 0.5)).toBe(0);
  });

  it('a loop that ends its stroke stops blending right where it closes', () => {
    const ended = { ...seam, settles: seam.closes };
    expect(seamWeightAt(ended, ended.closes)).toBe(1);
    expect(seamWeightAt(ended, ended.closes + 0.001)).toBe(0);
  });

  it('a dot that closes its stroke takes its neighbours around the circle, not across the lifted pen', () => {
    const lastPoint = 255;
    const dot: Seam = {
      opens: 86 / lastPoint,
      closes: 170 / lastPoint,
      settles: 170 / lastPoint,
      strength: 1,
    };
    expect(neighborsAround([dot], { index: 86, lastPoint })).toEqual({ before: 169, after: 87 });
    expect(neighborsAround([dot], { index: 170, lastPoint })).toEqual({ before: 169, after: 87 });
    expect(neighborsAround([dot], { index: 120, lastPoint })).toEqual({ before: 119, after: 121 });
    expect(neighborsAround([seam], { index: 102, lastPoint })).toEqual({ before: 101, after: 103 });
    expect(neighborsAround([], { index: lastPoint, lastPoint })).toEqual({
      before: 254,
      after: 255,
    });
  });

  it('a morph brings a seam in early and lets it go late, and never past full strength', () => {
    expect(blendedSeams([seam], { to: [seam], amount: 0.5 })).toEqual([{ ...seam, strength: 1 }]);
    expect(blendedSeams([], { to: [seam], amount: 0.15 })).toEqual([{ ...seam, strength: 0.5 }]);
    expect(blendedSeams([], { to: [seam], amount: 0.3 })).toEqual([{ ...seam, strength: 1 }]);
    expect(blendedSeams([seam], { to: [], amount: 0.7 })).toEqual([{ ...seam, strength: 1 }]);
    expect(blendedSeams([seam], { to: [], amount: 0.85 })[0]?.strength).toBeCloseTo(0.5);
    expect(blendedSeams([seam], { to: [], amount: 1 })).toEqual([]);
  });

  it('in a bend a seam blends only as much as its two ends touch', () => {
    const signBox = 400;
    const dot: Seam = { opens: 0, closes: 1, settles: 1, strength: 1 };
    const endsApart = (apart: number) =>
      touchingSeams([dot], {
        points: new Float32Array([0, 0, 10, 0, 20, 0, 30, 0, apart, 0]),
        lastPoint: 4,
        signBox,
      })[0]?.strength ?? 0;
    expect(endsApart(0)).toBe(1);
    expect(endsApart(signBox * SEAM_WHOLE_WITHIN_SHARE_OF_SIGN)).toBe(1);
    expect(endsApart(signBox * 0.3)).toBeGreaterThan(0);
    expect(endsApart(signBox * 0.3)).toBeLessThan(1);
    expect(endsApart(signBox * SEAM_GONE_BEYOND_SHARE_OF_SIGN)).toBe(0);
  });

  it('the uniforms keep the strongest seams and leave the rest empty', () => {
    const weak = { ...seam, opens: 0.6, closes: 0.7, settles: 0.71, strength: 0.1 };
    const uniforms = seamUniformsOf([weak, seam]);
    expect(uniforms).toHaveLength(MOST_SEAMS * 4);
    expect(Array.from(uniforms.slice(0, 8))).toEqual(
      [0.2, 0.4, 0.5, 1, 0.6, 0.7, 0.71, 0.1].map((value) => Math.fround(value)),
    );
    expect(Array.from(uniforms.slice(8))).toEqual(new Array(MOST_SEAMS * 4 - 8).fill(0));
  });
});
