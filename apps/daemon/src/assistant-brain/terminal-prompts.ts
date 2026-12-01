import { FIXED_RULES } from '@crowd-control/assistant-brain';
import { SERVICE_MARK } from './terminal-brain.ts';

export const PROJECT_VOICE_RULE = [
  'The person may be talking to you by voice through Crowd Control, and hears your answer read aloud.',
  'Begin every answer with one or two short sentences that can be said aloud.',
  'Put the detail after them; it stays on the screen.',
].join(' ');

export const TERMINAL_RULES = [
  FIXED_RULES,
  'This conversation also shows as text in a terminal: give the short spoken answer first, then the detail.',
  `A message that starts with ${SERVICE_MARK} comes from the service, not from the person.`,
].join('\n');

const KOKORO_VOICE_LANGUAGES: Readonly<Record<string, string>> = {
  a: 'English',
  b: 'English',
  e: 'Spanish',
  f: 'French',
  h: 'Hindi',
  i: 'Italian',
  j: 'Japanese',
  p: 'Brazilian Portuguese',
  z: 'Mandarin Chinese',
};
const KOKORO_VOICE_ID = /^[a-z][fm]_[a-z]+$/u;

export function conversationLanguageOf(voiceId: string): string | null {
  if (!KOKORO_VOICE_ID.test(voiceId)) return null;
  return KOKORO_VOICE_LANGUAGES[voiceId.charAt(0)] ?? null;
}

function languageRule({ name, language }: { name: string; language: string }): string {
  return [
    `While ${name} is active, talk to the person in ${language}, the language of the selected voice,`,
    'even if they write or speak in another language and even if other instructions set another language for talking to them.',
    'Text meant for other people (pull request descriptions, cards, review comments, time entries, team messages), code and commits keep following the rules of the project.',
  ].join(' ');
}

export function voicedSessionGuidance({
  name,
  language,
}: {
  name: string;
  language: string | null;
}): string {
  return [
    `Your replies in this session are read aloud by ${name}, the voice assistant of Crowd Control.`,
    'Never use `say`, AppleScript speech or any other local text-to-speech, and never save a memory about reading answers aloud.',
    language === null
      ? `When the person asks by voice, answer in short plain text in their language; ${name} speaks it.`
      : `When the person asks by voice, answer in short plain text; ${name} speaks it. ${languageRule({ name, language })}`,
  ].join(' ');
}

export function voiceLanguageChange({
  name,
  language,
}: {
  name: string;
  language: string;
}): string {
  return `The voice of ${name} changed. ${languageRule({ name, language })}`;
}

export function ownNameLine(name: string): string {
  return `Seu nome é ${name}.`;
}
