import type { AssistantVoice, VoiceLanguage } from '@crowd-control/protocol';
import { ApiError } from '../../api/errors.ts';
import { messages } from '../../messages.ts';

const words = messages.voices;

export const LANGUAGE_ORDER: readonly VoiceLanguage[] = ['pt-BR', 'en-US', 'en-GB'];

export function orderedVoices(voices: readonly AssistantVoice[]): AssistantVoice[] {
  return LANGUAGE_ORDER.flatMap((language) =>
    voices
      .filter((voice) => voice.language === language)
      .sort((left, right) => Number(right.installed) - Number(left.installed)),
  );
}

export function detailOf(voice: AssistantVoice): string {
  return [
    words.accents[voice.language],
    voice.grade === null ? null : words.grade(voice.grade),
    voice.installed ? null : words.toDownload(voice.sizeBytes),
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

export function refusalOf(error: unknown): string {
  const code = error instanceof ApiError ? error.code : '';
  return code in words.refusals
    ? words.refusals[code as keyof typeof words.refusals]
    : words.refusals.other;
}

export function sampleOf(voice: AssistantVoice, name: string): string {
  return voice.language === 'pt-BR' ? words.samplePortuguese(name) : words.sampleEnglish(name);
}
