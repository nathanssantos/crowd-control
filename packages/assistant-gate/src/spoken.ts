import type { SpeechLanguage } from './language.ts';

export const SPOKEN_TEXT_CHARS = 80;
const RAW_MARKS = /[{}[\]"<>\\]/g;
const LONG_NUMBER = /\d{4,}/g;
const SPACES = /\s+/g;
const WORD_JOINERS = /[_-]+/g;
const ELLIPSIS = '…';

const A_NUMBER: Readonly<Record<SpeechLanguage, string>> = { 'pt-BR': 'um número', en: 'a number' };

export function speakable(text: string, language: SpeechLanguage = 'pt-BR'): string {
  return text
    .replace(RAW_MARKS, ' ')
    .replace(LONG_NUMBER, A_NUMBER[language])
    .replace(SPACES, ' ')
    .trim();
}

export function spokenText(text: string, language: SpeechLanguage = 'pt-BR'): string {
  const plain = speakable(text, language);
  if (plain.length <= SPOKEN_TEXT_CHARS) return `“${plain}”`;
  return `“${plain.slice(0, SPOKEN_TEXT_CHARS).trimEnd()}${ELLIPSIS}”`;
}

export function spokenName(name: string, language: SpeechLanguage = 'pt-BR'): string {
  return speakable(name.replace(WORD_JOINERS, ' '), language);
}

export function lastPathPart(path: string): string {
  const parts = path.split('/').filter((part) => part.length > 0);
  return parts.at(-1) ?? path;
}
