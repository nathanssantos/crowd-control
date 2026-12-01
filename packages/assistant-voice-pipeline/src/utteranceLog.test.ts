import { describe, expect, it } from 'vitest';
import { describeDropped, describeEvidence } from './utteranceLog.ts';

describe('the speech evidence line', () => {
  it('says the floor and the ratio are unknown when no quiet audio came before the speech', () => {
    expect(
      describeEvidence({
        voicedFrames: 31,
        speechProbability: 0.9,
        levelDb: -30.3,
        floorDb: null,
        snrDb: null,
      }),
    ).toBe('voiced 31 frames, speech 0.90, level -30.3 dBFS, floor unknown, snr unknown');
  });

  it('says so when an older voice process sent no evidence', () => {
    expect(describeDropped({ reason: 'notSpeech' })).toBe(
      'voice dropped (notSpeech, unknown): no evidence',
    );
  });
});
