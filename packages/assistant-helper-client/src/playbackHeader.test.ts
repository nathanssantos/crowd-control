import { describe, expect, it } from 'vitest';
import { PlaybackHeaderError, playbackHeaderLine } from './playbackHeader.ts';

describe('playback header', () => {
  it('a 24 kHz stream with a speech id writes the line the helper expects', () => {
    expect(playbackHeaderLine({ sampleRate: 24_000, speech: 'reply-42' }).toString('ascii')).toBe(
      'CCPCM/1 rate=24000 speech=reply-42\n',
    );
  });

  it('without options the header says 16 kHz', () => {
    expect(playbackHeaderLine({}).toString('ascii')).toBe('CCPCM/1 rate=16000\n');
  });

  it('a rate the helper does not play is refused before anything is sent', () => {
    expect(() => playbackHeaderLine({ sampleRate: 44_100 as 16_000 })).toThrow(PlaybackHeaderError);
  });

  it.each(['', 'has space', 'a/b', 'x'.repeat(65)])('the speech id %j is refused', (speech) => {
    expect(() => playbackHeaderLine({ speech })).toThrow(PlaybackHeaderError);
  });
});
