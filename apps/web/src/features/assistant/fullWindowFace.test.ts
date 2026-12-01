import { describe, expect, it } from 'vitest';
import { fullWindowFaceHeightOf, fullWindowFaceStyle } from './fullWindowFace.ts';

describe('the face that fills a large window', () => {
  it('without the status row it never gets smaller than the face of the other windows, and keeps their shape as it grows', () => {
    expect(fullWindowFaceHeightOf('hidden')).toBe(188);
    expect(fullWindowFaceStyle('hidden')).toEqual({
      width: '100%',
      minHeight: '188px',
      aspectRatio: '744 / 188',
      maxWidth: `calc((100vh - 96px) * ${String(744 / 188)})`,
    });
  });

  it('with the status row it starts from the shorter face and leaves room for the row', () => {
    expect(fullWindowFaceHeightOf('shown')).toBe(144);
    expect(fullWindowFaceStyle('shown')).toEqual({
      width: '100%',
      minHeight: '144px',
      aspectRatio: '744 / 144',
      maxWidth: `calc((100vh - 128px) * ${String(744 / 144)})`,
    });
  });
});
