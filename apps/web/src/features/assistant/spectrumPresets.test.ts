import { describe, expect, it } from 'vitest';
import { SPECTRUM_BANDS } from './faceMotion.ts';
import { recordedLevelOf, SPECTRUM_FRAME_MS, spectrumOf } from './spectrumPresets.ts';

function loudest(bands: number[] | null): number {
  const values = bands ?? [];
  return values.indexOf(Math.max(...values));
}

describe('the spectra the gallery can feed', () => {
  it('a low voice is loud in the low bands, a sharp consonant in the high ones', () => {
    expect(loudest(spectrumOf('lowVoice'))).toBeLessThan(SPECTRUM_BANDS / 3);
    expect(loudest(spectrumOf('sharp'))).toBeGreaterThan((SPECTRUM_BANDS * 2) / 3);
  });

  it('every spectrum has one value per band, between 0 and 1', () => {
    for (const preset of ['lowVoice', 'sharp', 'music', 'silence'] as const) {
      const bands = spectrumOf(preset) ?? [];
      expect(bands).toHaveLength(SPECTRUM_BANDS);
      for (const band of bands) {
        expect(band).toBeGreaterThanOrEqual(0);
        expect(band).toBeLessThanOrEqual(1);
      }
    }
  });

  it('silence is all zeros, and no spectrum is no spectrum at all', () => {
    expect(spectrumOf('silence')?.every((band) => band === 0)).toBe(true);
    expect(spectrumOf('none')).toBeNull();
  });

  it('a recording plays its frames in time, and starts again at the end', () => {
    const first = spectrumOf('assistantSpeaking', 0);
    const next = spectrumOf('assistantSpeaking', SPECTRUM_FRAME_MS);
    expect(first).toHaveLength(SPECTRUM_BANDS);
    expect(next).not.toEqual(first);
    const lap = Array.from({ length: 1000 }, (_, frame) =>
      spectrumOf('vowel', frame * SPECTRUM_FRAME_MS),
    );
    const again = lap.findIndex((bands, frame) => frame > 0 && bands === lap[0]);
    expect(again).toBeGreaterThan(1);
  });

  it('the recorded quiet room is silence, and the recorded consonants are louder up high', () => {
    expect(spectrumOf('quietRoom', 0)?.every((band) => band === 0)).toBe(true);
    const high = (bands: number[] | null) => (bands ?? []).slice(16).reduce((a, b) => a + b, 0);
    const low = (bands: number[] | null) => (bands ?? []).slice(0, 6).reduce((a, b) => a + b, 0);
    const consonant = spectrumOf('consonant', 0);
    expect(high(consonant)).toBeGreaterThan(low(consonant));
  });

  it('a recording carries its own level, and a drawn spectrum has none', () => {
    expect(recordedLevelOf('assistantSpeaking', 0)).toBeGreaterThan(0);
    expect(recordedLevelOf('lowVoice', 0)).toBeNull();
  });
});
