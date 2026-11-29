import { describe, expect, it } from 'vitest';
import {
  echoToward,
  FACE_LOOKS,
  fallbackHeight,
  HEARD_LINE_SHARE,
  heardLineWeights,
  hearingTargetOf,
  hearingToward,
  heardSpectrum,
  loudnessOf,
  SPECTRUM_BANDS,
  spectrumToward,
  levelToward,
  lookOf,
  motionFor,
  weightsFor,
  weightsToward,
} from './faceMotion.ts';

describe('how the face moves', () => {
  it('unavailable looks like muted: flat and dim', () => {
    expect(lookOf('unavailable')).toBe('muted');
    expect(lookOf('thinking')).toBe('thinking');
  });

  it('a state is one look at full weight', () => {
    expect(weightsFor('waiting')).toEqual({
      idle: 0,
      listening: 0,
      thinking: 0,
      speaking: 0,
      waiting: 1,
      muted: 0,
    });
  });

  it('a change of state blends over a short time instead of jumping', () => {
    const halfway = weightsToward(weightsFor('idle'), {
      target: weightsFor('speaking'),
      elapsedS: 0.1,
    });
    expect(halfway.speaking).toBeGreaterThan(0.3);
    expect(halfway.speaking).toBeLessThan(0.7);
    expect(halfway.idle + halfway.speaking).toBeCloseTo(1);
    expect(
      weightsToward(halfway, { target: weightsFor('speaking'), elapsedS: 2 }).speaking,
    ).toBeCloseTo(1);
  });

  it('thinking while the person is heard asks for the heard line; thinking alone does not', () => {
    expect(hearingTargetOf({ look: 'thinking', hearingWhileThinking: true })).toBe(1);
    expect(hearingTargetOf({ look: 'thinking', hearingWhileThinking: false })).toBe(0);
  });

  it.each(FACE_LOOKS.filter((look) => look !== 'thinking'))(
    'when not thinking, the person heard adds no line to the %s look',
    (look) => {
      expect(hearingTargetOf({ look, hearingWhileThinking: true })).toBe(0);
    },
  );

  it('the heard line is the listening motion alone, at a smaller reach than listening', () => {
    expect(heardLineWeights(1)).toEqual({
      idle: 0,
      listening: HEARD_LINE_SHARE,
      thinking: 0,
      speaking: 0,
      waiting: 0,
      muted: 0,
    });
    expect(HEARD_LINE_SHARE).toBeLessThan(weightsFor('listening').listening);
  });

  it('the heard line follows the voice level', () => {
    const at = { time: 1.3, output: 0, weights: heardLineWeights(1) };
    const soft = fallbackHeight(0.43, { ...at, input: 0 });
    const loud = fallbackHeight(0.43, { ...at, input: 0.9 });
    expect(Math.abs(loud - soft)).toBeGreaterThan(0.05);
  });

  it('the heard line comes in and goes out over a short time instead of jumping', () => {
    const halfway = hearingToward(0, { target: 1, elapsedS: 0.1 });
    expect(halfway).toBeGreaterThan(0.3);
    expect(halfway).toBeLessThan(0.7);
    expect(hearingToward(1, { target: 0, elapsedS: 2 })).toBeCloseTo(0);
  });

  it('the level rises faster than it falls', () => {
    const rise = levelToward(0, { target: 1, elapsedS: 0.05 });
    const fall = 1 - levelToward(1, { target: 0, elapsedS: 0.05 });
    expect(rise).toBeGreaterThan(fall);
  });

  it('the echo follows the voice from behind', () => {
    expect(echoToward(0, { target: 1, elapsedS: 0.05 })).toBeLessThan(
      levelToward(0, { target: 1, elapsedS: 0.05 }),
    );
  });

  it('asking for less motion slows it, lowers the reaction and drops the cuts', () => {
    expect(motionFor(true)).toEqual({ pace: 0.25, levelShare: 0.55, glitches: 0 });
    expect(motionFor(false)).toEqual({ pace: 1, levelShare: 1, glitches: 1 });
  });

  it('the fallback line rests at its ends, is flat when muted, and grows with the voice', () => {
    const quiet = { input: 0, output: 0 };
    expect(fallbackHeight(0, { time: 3, weights: weightsFor('speaking'), ...quiet })).toBeCloseTo(
      0,
    );
    expect(
      fallbackHeight(0.4, { time: 3, weights: weightsFor('muted'), input: 1, output: 1 }),
    ).toBe(0);
    const soft = Math.abs(
      fallbackHeight(0.37, { time: 1, weights: weightsFor('speaking'), ...quiet }),
    );
    const loud = Math.abs(
      fallbackHeight(0.37, { time: 1, weights: weightsFor('speaking'), input: 0, output: 1 }),
    );
    expect(loud).toBeGreaterThan(soft);
  });

  it('a spectrum of the wrong size, or none, means the line of today', () => {
    expect(heardSpectrum(undefined, 1)).toBeNull();
    expect(heardSpectrum([], 1)).toBeNull();
    expect(heardSpectrum([0.5, 0.5], 1)).toBeNull();
    expect(
      spectrumToward(new Float32Array(SPECTRUM_BANDS), { target: null, elapsedS: 0.1 }),
    ).toBeNull();
  });

  it('each band rises faster than it falls, kept between 0 and 1, and less with reduced motion', () => {
    const loud = heardSpectrum(
      Array.from({ length: SPECTRUM_BANDS }, () => 2),
      1,
    );
    expect(loud?.[0]).toBe(1);
    const rising = spectrumToward(null, { target: loud, elapsedS: 0.05 })?.[0] ?? 0;
    const quiet = heardSpectrum(
      Array.from({ length: SPECTRUM_BANDS }, () => 0),
      1,
    );
    const falling = 1 - (spectrumToward(loud, { target: quiet, elapsedS: 0.05 })?.[0] ?? 0);
    expect(rising).toBeGreaterThan(falling);
    const calm = heardSpectrum(
      Array.from({ length: SPECTRUM_BANDS }, () => 1),
      motionFor(true).levelShare,
    );
    expect(calm?.[0]).toBeLessThan(1);
  });

  it('with a spectrum the height comes from the loudness of the bands, not from the level', () => {
    const silent = Array.from({ length: SPECTRUM_BANDS }, () => 0);
    const voiced = Array.from({ length: SPECTRUM_BANDS }, (_, band) => (band < 6 ? 0.6 : 0.2));
    expect(loudnessOf(silent, 0.8)).toBe(0);
    expect(loudnessOf(voiced, 0.03)).toBeGreaterThan(0.5);
    expect(
      loudnessOf(
        Array.from({ length: SPECTRUM_BANDS }, () => 1),
        0,
      ),
    ).toBe(1);
    expect(loudnessOf(undefined, 0.4)).toBeCloseTo(0.4);
    expect(loudnessOf([0.5], 0.4)).toBeCloseTo(0.4);
  });
});
