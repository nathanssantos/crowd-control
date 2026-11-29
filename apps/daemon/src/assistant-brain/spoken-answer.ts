import type { SpeechLanguage } from '@crowd-control/assistant-gate';

export const SPOKEN_BUDGET = 400;
const FUNCTION_WORDS: Readonly<Record<SpeechLanguage, ReadonlySet<string>>> = {
  'pt-BR': new Set([
    'o',
    'os',
    'as',
    'de',
    'do',
    'da',
    'que',
    'não',
    'é',
    'em',
    'um',
    'uma',
    'para',
    'com',
    'está',
    'no',
    'na',
    'eu',
    'você',
  ]),
  en: new Set([
    'the',
    'and',
    'is',
    'are',
    'to',
    'of',
    'that',
    'this',
    'it',
    'with',
    'for',
    'on',
    'not',
    'was',
    'have',
    'i',
    'you',
    'we',
    'will',
  ]),
};
const WORD = /\p{L}+/gu;

const FENCE = /```[\s\S]*?(?:```|$)/gu;
const INLINE_CODE = /`[^`\n]*`/gu;
const BARE_ADDRESS = /\b(?:https?:\/\/|www\.)\S+/giu;
const HEADING_OR_BULLET = /^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/u;
const EMPHASIS = /(\*\*|__|\*|_)(\S[^*_]*)\1/gu;
const SENTENCE_END = /[.!?…](?=\s|$)/gu;

export interface SpokenPart {
  text: string;
  leftOut: boolean;
}

type LinkSearch =
  { kind: 'link'; end: number; label: string } | { kind: 'retry'; from: number } | { kind: 'stop' };

function linkStartingAt(text: string, open: number): LinkSearch {
  const close = text.indexOf(']', open + 1);
  if (close === -1) return { kind: 'stop' };
  const target = close + 1;
  if (close === open + 1 || text[target] !== '(') return { kind: 'retry', from: target };
  const end = text.indexOf(')', target + 1);
  if (end === -1) return { kind: 'stop' };
  return { kind: 'link', end: end + 1, label: text.slice(open + 1, close) };
}

function withLinkLabels(text: string): string {
  let result = '';
  let copied = 0;
  let open = text.indexOf('[');
  while (open !== -1) {
    const search = linkStartingAt(text, open);
    if (search.kind === 'stop') break;
    if (search.kind === 'retry') {
      open = text.indexOf('[', search.from);
      continue;
    }
    result += text.slice(copied, open) + search.label;
    copied = search.end;
    open = text.indexOf('[', copied);
  }
  return result + text.slice(copied);
}

function readable(paragraph: string): { text: string; leftOut: boolean } {
  let leftOut = false;
  const kept = paragraph
    .split('\n')
    .filter((line) => {
      if (line.trimStart().startsWith('|')) {
        leftOut = true;
        return false;
      }
      return true;
    })
    .map((line) => line.replace(HEADING_OR_BULLET, ''))
    .join(' ');
  const withoutLinks = withLinkLabels(kept);
  const withoutAddresses = withoutLinks.replace(BARE_ADDRESS, () => {
    leftOut = true;
    return '';
  });
  const withoutCode = withoutAddresses.replace(INLINE_CODE, (code) => code.slice(1, -1));
  const text = withoutCode.replace(EMPHASIS, '$2').replace(/\s+/gu, ' ').trim();
  return { text, leftOut };
}

function cutAtSentence(text: string, room: number): string {
  if (text.length <= room) return text;
  let cut = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    const end = match.index + 1;
    if (end > room) break;
    cut = end;
  }
  if (cut > 0) return text.slice(0, cut);
  const first = SENTENCE_END.exec(text);
  SENTENCE_END.lastIndex = 0;
  return first === null ? text.slice(0, room).trimEnd() : text.slice(0, first.index + 1);
}

export function spokenPart(block: string, alreadySpoken: number): SpokenPart {
  const withoutFences = block.replace(FENCE, '\n\n');
  const hadCode = withoutFences !== block;
  const paragraphs = withoutFences
    .split(/\n\s*\n/u)
    .map((paragraph) => readable(paragraph))
    .filter((paragraph) => paragraph.text !== '' || paragraph.leftOut);
  const first = paragraphs.find((paragraph) => paragraph.text !== '');
  const room = SPOKEN_BUDGET - alreadySpoken;
  if (first === undefined || room <= 0) {
    return { text: '', leftOut: hadCode || paragraphs.length > 0 || block.trim() !== '' };
  }
  const text = cutAtSentence(first.text, room);
  const leftOut =
    hadCode ||
    first.leftOut ||
    text.length < first.text.length ||
    paragraphs.some((paragraph) => paragraph !== first);
  return { text, leftOut };
}

export function firstSentences(text: string, count: number): string {
  let found = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    found += 1;
    if (found === count) return text.slice(0, match.index + 1);
  }
  return text;
}

export function languageOfText(text: string): SpeechLanguage | null {
  const words = text.toLowerCase().match(WORD) ?? [];
  const count = (language: SpeechLanguage) =>
    words.filter((word) => FUNCTION_WORDS[language].has(word)).length;
  const portuguese = count('pt-BR');
  const english = count('en');
  if (portuguese === english) return null;
  return portuguese > english ? 'pt-BR' : 'en';
}
