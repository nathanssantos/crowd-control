import { describe, expect, it } from 'vitest';
import {
  CHUNK_POINTS,
  columnLayoutOf,
  GLOW_REACH_PX,
  PATH_CHUNKS,
  pathUniformsOf,
} from './pathUniforms.ts';
import { placedLine, placedSign, trembleOf } from './signLayout.ts';
import { SIGNS } from './signLibrary.ts';
import { PATH_POINTS, resampled } from './signResample.ts';

const CANVAS = { width: 1104, height: 288, lineUnit: 2 };

describe('what the drawing pass receives', () => {
  it('a line spread along the canvas has the span of the canvas and the height of the line', () => {
    const uniforms = pathUniformsOf(
      { ...placedLine(CANVAS), fold: 0, presence: 1, calm: 1 },
      CANVAS,
    );
    expect(uniforms.span).toBeCloseTo(CANVAS.width, 3);
    expect(uniforms.amplitude).toBe(CANVAS.height / 2);
    expect(uniforms.cutoff).toBe(CANVAS.height / 2 + GLOW_REACH_PX * CANVAS.lineUnit);
  });

  it('a held sign trembles with a small amplitude of its own size', () => {
    const sign = placedSign(resampled(SIGNS.heart), CANVAS);
    expect(
      pathUniformsOf({ ...sign, fold: 1, presence: 1, calm: 1 }, CANVAS).amplitude,
    ).toBeCloseTo(trembleOf(CANVAS));
  });

  it('every chunk circle holds its points and the point that joins the next chunk', () => {
    const sign = placedSign(resampled(SIGNS.envelope), CANVAS);
    const { chunks } = pathUniformsOf({ ...sign, fold: 1, presence: 1, calm: 1 }, CANVAS);
    for (let chunk = 0; chunk < PATH_CHUNKS; chunk += 1) {
      const last = Math.min((chunk + 1) * CHUNK_POINTS, PATH_POINTS - 1);
      for (let index = chunk * CHUNK_POINTS; index <= last; index += 1) {
        const away = Math.hypot(
          (sign.points[index * 2] ?? 0) - (chunks[chunk * 4] ?? 0),
          (sign.points[index * 2 + 1] ?? 0) - (chunks[chunk * 4 + 1] ?? 0),
        );
        expect(away).toBeLessThanOrEqual((chunks[chunk * 4 + 2] ?? 0) + 1e-3);
      }
    }
  });

  it('the columns reach past both ends as far as the farthest neighbour', () => {
    expect(columnLayoutOf(1104, 2)).toEqual({ margin: 38, span: 2208, texels: 2284 });
    expect(columnLayoutOf(552, 1)).toEqual({ margin: 20, span: 1104, texels: 1144 });
  });
});
