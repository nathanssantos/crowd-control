import { describe, expect, it } from 'vitest';
import { galleryQueryOf } from './signsGalleryQuery.ts';

describe('the address of the signs gallery', () => {
  it('with nothing asked it opens idle and asleep, with the shapes of the states, at half level, in the tab size, moving', () => {
    expect(galleryQueryOf('')).toEqual({
      look: 'idle',
      conversation: 'asleep',
      stateShapes: true,
      hearingWhileThinking: false,
      level: 0.5,
      spectrum: 'none',
      size: 'tab',
      reducedMotion: false,
      guessStrip: true,
      stillAt: null,
      sign: null,
      text: null,
    });
  });

  it('reads the look, the conversation, the shapes, the person heard, the level, the spectrum, the size, reduced motion, the guessing strip, a still time, a sign and a text', () => {
    expect(
      galleryQueryOf(
        '?look=speaking&conversation=open&shapes=0&hearing=1&level=0.8&spectrum=sharp&size=compact&reduced=1&guesses=0&still=2.5&sign=heart&text=ok',
      ),
    ).toEqual({
      look: 'speaking',
      conversation: 'open',
      stateShapes: false,
      hearingWhileThinking: true,
      level: 0.8,
      spectrum: 'sharp',
      size: 'compact',
      reducedMotion: true,
      guessStrip: false,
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
