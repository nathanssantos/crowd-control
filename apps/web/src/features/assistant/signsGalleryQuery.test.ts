import { describe, expect, it } from 'vitest';
import { galleryQueryOf } from './signsGalleryQuery.ts';

describe('the address of the signs gallery', () => {
  it('with nothing asked it opens idle, at half level, in the tab size, moving', () => {
    expect(galleryQueryOf('')).toEqual({
      look: 'idle',
      level: 0.5,
      size: 'tab',
      reducedMotion: false,
      stillAt: null,
      sign: null,
      text: null,
    });
  });

  it('reads the look, the level, the size, reduced motion, a still time, a sign and a text', () => {
    expect(
      galleryQueryOf(
        '?look=speaking&level=0.8&size=compact&reduced=1&still=2.5&sign=heart&text=ok',
      ),
    ).toEqual({
      look: 'speaking',
      level: 0.8,
      size: 'compact',
      reducedMotion: true,
      stillAt: 2.5,
      sign: 'heart',
      text: 'ok',
    });
  });

  it('ignores a look or a size it does not know, and keeps the level between 0 and 1', () => {
    const query = galleryQueryOf('?look=dancing&size=huge&level=7&still=soon');
    expect(query.look).toBe('idle');
    expect(query.size).toBe('tab');
    expect(query.level).toBe(1);
    expect(query.stillAt).toBeNull();
    expect(galleryQueryOf('?level=-3').level).toBe(0);
  });
});
