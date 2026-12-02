import { describe, expect, it } from 'vitest';
import { describeDropped, describeEvidence, describeHeard } from './utteranceLog.ts';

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

describe('the heard line', () => {
  it('says how long the subtitle tail cut from the utterance was, never its words', () => {
    expect(
      describeHeard({ source: 'pushToTalk', text: 'Abre o loop.', strippedTailCharacters: 26 }),
    ).toBe(
      'voice heard (pushToTalk): 12 characters, subtitle tail of 26 characters cut, no evidence',
    );
  });

  it('says nothing about a tail when none was cut', () => {
    expect(describeHeard({ source: 'wake', text: 'Abre o loop.', strippedTailCharacters: 0 })).toBe(
      'voice heard (wake): 12 characters, no evidence',
    );
  });
});
