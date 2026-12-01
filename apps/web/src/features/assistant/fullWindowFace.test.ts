import { describe, expect, it } from 'vitest';
import { fullWindowFaceSmallestSideOf, fullWindowFaceStyle } from './fullWindowFace.ts';

describe('the face that fills a large window', () => {
  it('without the status row it spans the width and grows in height up to the window, never past square nor below the face of the other windows', () => {
    expect(fullWindowFaceSmallestSideOf('hidden')).toBe(188);
    expect(fullWindowFaceStyle('hidden')).toEqual({
      width: '100%',
      aspectRatio: '1 / 1',
      minHeight: '188px',
      maxHeight: 'calc(100vh - 96px)',
    });
  });

  it('with the status row it starts from the shorter face and leaves room for the row', () => {
    expect(fullWindowFaceSmallestSideOf('shown')).toBe(144);
    expect(fullWindowFaceStyle('shown')).toEqual({
      width: '100%',
      aspectRatio: '1 / 1',
      minHeight: '144px',
      maxHeight: 'calc(100vh - 128px)',
    });
  });
});
