import { z } from 'zod';
import { SPECTRUM_BANDS } from './faceMotion.ts';
import recorded from './spectrumFrames.json';

const RECORDED = [
  'assistantSpeaking',
  'vowel',
  'consonant',
  'personSpeaking',
  'quietRoom',
] as const;
type Recorded = (typeof RECORDED)[number];
const DRAWN = ['lowVoice', 'sharp', 'music', 'silence'] as const;
type Drawn = (typeof DRAWN)[number];

export const SPECTRUM_PRESETS = ['none', ...DRAWN, ...RECORDED] as const;
export type SpectrumPreset = (typeof SPECTRUM_PRESETS)[number];

const recordingSchema = z.object({
  side: z.enum(['input', 'output']),
  frames: z
    .array(
      z.object({
        level: z.number(),
        bands: z.array(z.number().min(0).max(1)).length(SPECTRUM_BANDS),
      }),
    )
    .min(1),
});
const fixtureSchema = z.object({
  frameMs: z.number().positive(),
  bandCount: z.literal(SPECTRUM_BANDS),
  recordings: z.object(
    Object.fromEntries(RECORDED.map((name) => [name, recordingSchema])) as Record<
      Recorded,
      typeof recordingSchema
    >,
  ),
});
const FIXTURE = fixtureSchema.parse(recorded);
export const SPECTRUM_FRAME_MS = FIXTURE.frameMs;

function isRecorded(preset: SpectrumPreset): preset is Recorded {
  return RECORDED.some((name) => name === preset);
}

interface Bump {
  band: number;
  height: number;
  spread: number;
}

const BUMPS: Record<Drawn, Bump[]> = {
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

export function recordedLevelOf(preset: SpectrumPreset, elapsedMs: number): number | null {
  if (!isRecorded(preset)) return null;
  const { frames } = FIXTURE.recordings[preset];
  return frames[frameIndex(frames.length, elapsedMs)]?.level ?? null;
}

function frameIndex(count: number, elapsedMs: number): number {
  return Math.floor(Math.max(elapsedMs, 0) / SPECTRUM_FRAME_MS) % count;
}

export function spectrumOf(preset: SpectrumPreset, elapsedMs = 0): number[] | null {
  if (preset === 'none') return null;
  if (isRecorded(preset)) {
    const { frames } = FIXTURE.recordings[preset];
    return frames[frameIndex(frames.length, elapsedMs)]?.bands ?? null;
  }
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
