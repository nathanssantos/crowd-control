import { FIXED_RULES } from '@crowd-control/assistant-brain';
import { SERVICE_MARK } from './terminal-brain.ts';

export const PROJECT_VOICE_RULE = [
  'The person may be talking to you by voice through Crowd Control, and hears your answer read aloud.',
  'Begin every answer with one or two short sentences that can be said aloud, in the language of the question.',
  'Put the detail after them; it stays on the screen.',
].join(' ');

export const TERMINAL_RULES = [
  FIXED_RULES,
  'This conversation also shows as text in a terminal: give the short spoken answer first, then the detail.',
  `A message that starts with ${SERVICE_MARK} comes from the service, not from the person.`,
].join('\n');

export function voicedSessionGuidance(name: string): string {
  return [
    `Your replies in this session are read aloud by ${name}, the voice assistant of Crowd Control.`,
    'Never use `say`, AppleScript speech or any other local text-to-speech, and never save a memory about reading answers aloud.',
    `When the person asks by voice, answer in short plain text in their language; ${name} speaks it.`,
  ].join(' ');
}

export function ownNameLine(name: string): string {
  return `Seu nome é ${name}.`;
}
