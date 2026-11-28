import { PLAYBACK_SAMPLE_RATES, type PlaybackSampleRate } from './schemas.ts';

export const PLAYBACK_HEADER_MAGIC = 'CCPCM/1 ';
const SPEECH_PATTERN = /^[\w.-]{1,64}$/;

export interface PlaybackHeaderOptions {
  sampleRate?: PlaybackSampleRate;
  speech?: string;
}

export class PlaybackHeaderError extends Error {
  override readonly name = 'PlaybackHeaderError';
}

export function playbackHeaderLine(options: PlaybackHeaderOptions): Buffer {
  const sampleRate = options.sampleRate ?? 16_000;
  if (!PLAYBACK_SAMPLE_RATES.includes(sampleRate)) {
    throw new PlaybackHeaderError(`sampleRate must be one of ${PLAYBACK_SAMPLE_RATES.join(', ')}`);
  }
  const fields = [`rate=${sampleRate}`];
  if (options.speech !== undefined) {
    if (!SPEECH_PATTERN.test(options.speech)) {
      throw new PlaybackHeaderError('speech must be 1 to 64 characters from A-Z a-z 0-9 . _ -');
    }
    fields.push(`speech=${options.speech}`);
  }
  return Buffer.from(`${PLAYBACK_HEADER_MAGIC}${fields.join(' ')}\n`, 'ascii');
}
