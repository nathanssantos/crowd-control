import { SPECTRUM_BANDS } from './faceMotion.ts';

export const SPECTRUM_PRESETS = ['none', 'lowVoice', 'sharp', 'music', 'silence'] as const;
export type SpectrumPreset = (typeof SPECTRUM_PRESETS)[number];

interface Bump {
  band: number;
  height: number;
  spread: number;
}

const BUMPS: Record<Exclude<SpectrumPreset, 'none'>, Bump[]> = {
  lowVoice: [
    { band: 1, height: 0.85, spread: 1.5 },
    { band: 4, height: 0.55, spread: 2 },
  ],
  sharp: [
    { band: 21, height: 0.9, spread: 1.8 },
    { band: 2, height: 0.1, spread: 2 },
  ],
  music: [
    { band: 0, height: 0.8, spread: 1.5 },
    { band: 7, height: 0.6, spread: 2 },
    { band: 14, height: 0.55, spread: 1.5 },
    { band: 20, height: 0.4, spread: 1.5 },
  ],
  silence: [],
};

export function spectrumOf(preset: SpectrumPreset): number[] | null {
  if (preset === 'none') return null;
  return Array.from({ length: SPECTRUM_BANDS }, (_, band) =>
    Math.min(
      1,
      BUMPS[preset].reduce(
        (sum, bump) => sum + bump.height * Math.exp(-(((band - bump.band) / bump.spread) ** 2)),
        0,
      ),
    ),
  );
}
