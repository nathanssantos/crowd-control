import type { AnswerSummary, SummarizeAnswer } from '@crowd-control/assistant-brain';
import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import { answeredInTheTerminal } from './service-speech.ts';

export const SPOKEN_BUDGET = 400;
export const DIRECT_ANSWER_LENGTH = 240;
export const SUMMARY_LENGTH_LIMIT = 500;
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
const HEADING = /^\s*#{1,6}\s+/u;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/u;
const TABLE_ROW = /^\s*\|/u;
const INDENTED = /^\s+\S/u;
const ENDS_A_THOUGHT = /[.!?…:]$/u;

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

interface RawUnits {
  units: string[];
  leftOut: boolean;
}

interface UnitReader {
  units: string[][];
  current: string[] | null;
  currentIsItem: boolean;
  leftOut: boolean;
}

function closeUnit(reader: UnitReader): void {
  if (reader.current !== null) reader.units.push(reader.current);
  reader.current = null;
  reader.currentIsItem = false;
}

function readLine(reader: UnitReader, line: string): void {
  if (line.trim() === '' || HEADING.test(line)) {
    closeUnit(reader);
    return;
  }
  if (TABLE_ROW.test(line)) {
    reader.leftOut = true;
    closeUnit(reader);
    return;
  }
  const continuesItem = reader.currentIsItem && INDENTED.test(line) && !LIST_ITEM.test(line);
  if (LIST_ITEM.test(line) || (reader.currentIsItem && !continuesItem)) closeUnit(reader);
  if (reader.current === null) {
    reader.current = [];
    reader.currentIsItem = LIST_ITEM.test(line);
  }
  reader.current.push(line);
}

function rawUnitsOf(answer: string): RawUnits {
  const withoutFences = answer.replace(FENCE, '\n\n');
  const reader: UnitReader = {
    units: [],
    current: null,
    currentIsItem: false,
    leftOut: withoutFences !== answer,
  };
  for (const line of withoutFences.split('\n')) readLine(reader, line);
  closeUnit(reader);
  return { units: reader.units.map((lines) => lines.join('\n')), leftOut: reader.leftOut };
}

function spokenUnitsOf(answer: string): { units: string[]; leftOut: boolean } {
  const raw = rawUnitsOf(answer);
  let leftOut = raw.leftOut;
  const units = raw.units.flatMap((unit) => {
    const read = readable(unit);
    if (read.leftOut) leftOut = true;
    if (read.text === '') return [];
    return [ENDS_A_THOUGHT.test(read.text) ? read.text : `${read.text}.`];
  });
  return { units, leftOut };
}

function thoughtGroups(units: readonly string[]): string[] {
  const groups: string[] = [];
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index] ?? '';
    const next = units[index + 1];
    if (!unit.endsWith(':')) groups.push(unit);
    else if (next === undefined) groups.push(`${unit.slice(0, -1)}.`);
    else {
      groups.push(`${unit} ${next}`);
      index += 1;
    }
  }
  return groups;
}

function sentencesOf(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    sentences.push(text.slice(start, match.index + 1).trim());
    start = match.index + 1;
  }
  const rest = text.slice(start).trim();
  return rest === '' ? sentences : [...sentences, rest];
}

function wholeSentencesWithin(text: string, room: number): string {
  if (text.length <= room) return text;
  const sentences = sentencesOf(text);
  let kept = sentences[0] ?? text;
  for (const sentence of sentences.slice(1)) {
    if (kept.length + 1 + sentence.length > room) break;
    kept = `${kept} ${sentence}`;
  }
  return kept;
}

function lastQuestionIn(units: readonly string[]): string | null {
  const last = units.at(-1);
  if (last === undefined) return null;
  return sentencesOf(last).findLast((sentence) => sentence.endsWith('?')) ?? null;
}

export function questionToTheOwner(answer: string): string | null {
  return lastQuestionIn(spokenUnitsOf(answer).units);
}

function groupsWithin(groups: readonly string[], budget: number): SpokenPart {
  const [first, ...rest] = groups;
  if (first === undefined) return { text: '', leftOut: false };
  let text = wholeSentencesWithin(first, budget);
  let leftOut = text !== first;
  for (const group of rest) {
    if (leftOut || text.length + 1 + group.length > budget) {
      leftOut = true;
      break;
    }
    text = `${text} ${group}`;
  }
  return { text, leftOut };
}

export function spokenFallback(answer: string, budget = SPOKEN_BUDGET): SpokenPart {
  const { units, leftOut: dropped } = spokenUnitsOf(answer);
  const kept = groupsWithin(thoughtGroups(units), budget);
  const question = lastQuestionIn(units);
  if (question === null || kept.text.includes(question)) {
    return { text: kept.text, leftOut: dropped || kept.leftOut };
  }
  return { text: `${kept.text} ${question}`.trim(), leftOut: true };
}

export function acceptedSummary(
  summary: AnswerSummary | null,
  answered: { answer: string; language: SpeechLanguage },
): SpokenPart | null {
  if (summary === null) return null;
  const text = readable(summary.spoken).text;
  if (text === '' || text.length > SUMMARY_LENGTH_LIMIT) return null;
  const written = languageOfText(text);
  if (written !== null && written !== answered.language) return null;
  if (questionToTheOwner(answered.answer) !== null && !text.includes('?')) return null;
  return { text, leftOut: summary.leftOut };
}

function writtenInAnotherLanguage(answer: string, language: SpeechLanguage): boolean {
  const written = languageOfText(answer);
  return written !== null && written !== language;
}

function withoutSummary(answer: string, language: SpeechLanguage): SpokenPart {
  if (writtenInAnotherLanguage(answer, language)) {
    return { text: answeredInTheTerminal(language), leftOut: false };
  }
  return spokenFallback(answer);
}

export function immediateFinalAnswer(
  answer: string,
  speech: { language: SpeechLanguage; canSummarize: boolean },
): SpokenPart | null {
  if (!speech.canSummarize) return withoutSummary(answer, speech.language);
  if (writtenInAnotherLanguage(answer, speech.language)) return null;
  const whole = spokenFallback(answer);
  return !whole.leftOut && whole.text.length <= DIRECT_ANSWER_LENGTH ? whole : null;
}

export async function summarizedFinalAnswer(
  answer: string,
  speech: { language: SpeechLanguage; summarize: SummarizeAnswer },
): Promise<SpokenPart> {
  const { language, summarize } = speech;
  const summary = await Promise.resolve()
    .then(() => summarize({ answer, language }))
    .catch(() => null);
  return acceptedSummary(summary, { answer, language }) ?? withoutSummary(answer, language);
}
