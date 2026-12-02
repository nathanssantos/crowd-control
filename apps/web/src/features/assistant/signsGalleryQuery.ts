import { FACE_LOOKS, type FaceLook } from './faceMotion.ts';
import type { Conversation } from './signs/stateShapes.ts';
import { SPECTRUM_PRESETS, type SpectrumPreset } from './spectrumPresets.ts';

export const GALLERY_SIZES = ['compact', 'tab', 'wide'] as const;
export const CONVERSATIONS = ['asleep', 'open'] as const satisfies readonly Conversation[];
export type GallerySize = (typeof GALLERY_SIZES)[number];

export interface GalleryQuery {
  look: FaceLook;
  conversation: Conversation;
  stateShapes: boolean;
  hearingWhileThinking: boolean;
  level: number;
  spectrum: SpectrumPreset;
  size: GallerySize;
  reducedMotion: boolean;
  guessStrip: boolean;
  stillAt: number | null;
  sign: string | null;
  text: string | null;
}

const DEFAULT_LEVEL = 0.5;
const ON = '1';
const OFF = '0';

interface Choice<T extends string> {
  asked: string | null;
  fallback: T;
}

function oneOf<T extends string>(choices: readonly T[], { asked, fallback }: Choice<T>): T {
  return choices.find((choice) => choice === asked) ?? fallback;
}

function numberOf(asked: string | null): number | null {
  if (asked === null || asked.trim() === '') return null;
  const value = Number(asked);
  return Number.isFinite(value) ? value : null;
}

export function galleryQueryOf(search: string): GalleryQuery {
  const query = new URLSearchParams(search);
  const level = numberOf(query.get('level'));
  return {
    look: oneOf(FACE_LOOKS, { asked: query.get('look'), fallback: 'idle' }),
    conversation: oneOf(CONVERSATIONS, { asked: query.get('conversation'), fallback: 'asleep' }),
    stateShapes: query.get('shapes') !== OFF,
    hearingWhileThinking: query.get('hearing') === ON,
    level: level === null ? DEFAULT_LEVEL : Math.min(Math.max(level, 0), 1),
    spectrum: oneOf(SPECTRUM_PRESETS, { asked: query.get('spectrum'), fallback: 'none' }),
    size: oneOf(GALLERY_SIZES, { asked: query.get('size'), fallback: 'tab' }),
    reducedMotion: query.get('reduced') === ON,
    guessStrip: query.get('guesses') !== OFF,
    stillAt: numberOf(query.get('still')),
    sign: query.get('sign'),
    text: query.get('text'),
  };
}
