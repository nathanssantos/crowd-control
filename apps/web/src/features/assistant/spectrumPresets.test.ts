import { describe, expect, it } from 'vitest';
import { SPECTRUM_BANDS } from './faceMotion.ts';
import { spectrumOf } from './spectrumPresets.ts';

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
});
