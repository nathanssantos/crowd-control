export type SpeechLanguage = 'pt-BR' | 'en';

const ENGLISH_VOICE_PREFIXES: ReadonlySet<string> = new Set(['a', 'b']);

export function voiceLanguage(voiceId: unknown): SpeechLanguage {
  return typeof voiceId === 'string' && ENGLISH_VOICE_PREFIXES.has(voiceId.charAt(0))
    ? 'en'
    : 'pt-BR';
}

export function answerLanguageOf(answerLanguage: unknown, voiceId: unknown): SpeechLanguage {
  if (answerLanguage === 'en' || answerLanguage === 'pt-BR') return answerLanguage;
  return voiceLanguage(voiceId);
}
