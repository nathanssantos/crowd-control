export type Interruption =
  | 'noise'
  | 'wake'
  | 'stop'
  | 'close'
  | 'cancel'
  | 'quiet'
  | 'voice_back'
  | 'louder'
  | 'softer'
  | 'request';

export const CANCEL_PHRASES = ['cancela', 'cancelar', 'cancela isso'];
export const REFUSAL_PHRASES = ['nao', 'nao manda', 'nao envia'];
export const QUIET_PHRASES = ['fica quieto', 'fique quieto', 'fica quieta', 'fique quieta'];
export const LOUDER_PHRASES = ['fala mais alto', 'mais alto', 'aumenta o volume'];
export const SOFTER_PHRASES = ['fala mais baixo', 'mais baixo', 'abaixa o volume'];
export const VOICE_BACK_PHRASES = [
  'pode falar',
  'volta a falar',
  'fala de novo',
  'pode voltar a falar',
];

const SHORTEST_WORDS = 2;
const SHORTEST_SYLLABLES = 2;

export function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function withoutLeadingWake(text: string, wakes: string[]): string {
  const wake = wakes.find((phrase) => text.startsWith(`${phrase} `));
  return wake === undefined ? text : text.slice(wake.length + 1);
}

export function interruptionOf(
  text: string,
  phrases: { wakePhrases: string[]; stopPhrases: string[]; closingPhrases: string[] },
): Interruption {
  const heard = folded(text);
  if (heard === '') return 'noise';
  const wakes = phrases.wakePhrases.map(folded).filter((phrase) => phrase !== '');
  if (wakes.includes(heard)) return 'wake';
  const rest = withoutLeadingWake(heard, wakes);
  if (QUIET_PHRASES.includes(rest)) return 'quiet';
  if (CANCEL_PHRASES.includes(rest)) return 'cancel';
  if (VOICE_BACK_PHRASES.includes(rest)) return 'voice_back';
  if (LOUDER_PHRASES.includes(rest)) return 'louder';
  if (SOFTER_PHRASES.includes(rest)) return 'softer';
  if (phrases.stopPhrases.map(folded).includes(rest)) return 'stop';
  if (phrases.closingPhrases.map(folded).includes(rest)) return 'close';
  return 'request';
}

export function dropsPendingRequest(text: string, wakePhrases: string[]): boolean {
  const wakes = wakePhrases.map(folded).filter((phrase) => phrase !== '');
  const rest = withoutLeadingWake(folded(text), wakes);
  return REFUSAL_PHRASES.includes(rest) || CANCEL_PHRASES.includes(rest);
}

function syllablesOf(word: string): number {
  return word.match(/[aeiouy]+/gu)?.length ?? 0;
}

export function wakePhraseIsShort(phrase: string): boolean {
  const words = folded(phrase)
    .split(' ')
    .filter((word) => word !== '');
  const syllables = words.reduce((total, word) => total + syllablesOf(word), 0);
  return words.length < SHORTEST_WORDS || syllables < SHORTEST_SYLLABLES;
}
