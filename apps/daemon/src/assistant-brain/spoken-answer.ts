import {
  type AnswerSummary,
  type AnswerSummaryRequest,
  SpokenSummaryTimedOut,
  type SummarizeAnswer,
} from '@crowd-control/assistant-brain';
import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import { answeredInTheTerminal } from './service-speech.ts';

export const SPOKEN_BUDGET = 400;
export const SPOKEN_CEILING = 900;
export const WHOLE_ANSWER_LENGTH = 900;
export const SUMMARY_LENGTH_LIMIT = 500;
export const SUMMARY_MAX_WORDS = 75;
const SUMMARY_SHARE_OF_THE_ANSWER = 0.5;
const SHORTER_SUMMARY_SHARE = 0.75;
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
const SPOKEN_WORD = /\S+/gu;
const NOT_A_WORD = /[^\p{L}\p{N}]+/gu;
const PARTIAL_LIST_MIN_ITEMS = 3;
const PARTIAL_LIST_MIN_NAMED = 2;
const NAMED_ITEM_MIN_LENGTH = 8;

const FENCE = /```[\s\S]*?(?:```|$)/gu;
const INLINE_CODE = /`[^`\n]*`/gu;
const BARE_ADDRESS = /\b(?:https?:\/\/|www\.)\S+/giu;
const HEADING_OR_BULLET = /^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/u;
const HEADING = /^\s*#{1,6}\s+/u;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/u;
const TABLE_ROW = /^\s*\|/u;
const INDENTED = /^\s+\S/u;
const ENDS_A_THOUGHT = /[.!?…:]$/u;
const QUOTE_MARK = /^\s*(?:>\s?)+/u;
const TRAILING_ITEM_MARKS: ReadonlySet<string> = new Set([';', ',']);

const EMPHASIS = /(\*\*|__|\*|_)(\S[^*_]*)\1/gu;
const SENTENCE_END = /[.!?…](?=\s|$)/gu;

type Warn = (message: string) => void;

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

function languageOfText(text: string): SpeechLanguage | null {
  const words = text.toLowerCase().match(WORD) ?? [];
  const count = (language: SpeechLanguage) =>
    words.filter((word) => FUNCTION_WORDS[language].has(word)).length;
  const portuguese = count('pt-BR');
  const english = count('en');
  if (portuguese === english) return null;
  return portuguese > english ? 'pt-BR' : 'en';
}

type UnitKind = 'paragraph' | 'item' | 'quote';

interface RawUnit {
  kind: UnitKind;
  lines: string[];
  afterHeading: boolean;
}

interface UnitReader {
  units: RawUnit[];
  current: RawUnit | null;
  headingBefore: boolean;
  leftOut: boolean;
}

function closeUnit(reader: UnitReader): void {
  if (reader.current !== null) reader.units.push(reader.current);
  reader.current = null;
}

function kindOfLine(line: string): UnitKind {
  if (QUOTE_MARK.test(line)) return 'quote';
  return LIST_ITEM.test(line) ? 'item' : 'paragraph';
}

function readSeparator(reader: UnitReader, line: string): boolean {
  const heading = HEADING.test(line);
  if (line.trim() !== '' && !heading && !TABLE_ROW.test(line)) return false;
  if (TABLE_ROW.test(line)) reader.leftOut = true;
  if (heading) reader.headingBefore = true;
  closeUnit(reader);
  return true;
}

function unitFor(reader: UnitReader, { kind, line }: { kind: UnitKind; line: string }): RawUnit {
  const current = reader.current;
  const continuesItem = current?.kind === 'item' && kind === 'paragraph' && INDENTED.test(line);
  if (current !== null && (continuesItem || (kind !== 'item' && current.kind === kind))) {
    return current;
  }
  closeUnit(reader);
  const opened: RawUnit = { kind, lines: [], afterHeading: reader.headingBefore };
  reader.current = opened;
  reader.headingBefore = false;
  return opened;
}

function readLine(reader: UnitReader, line: string): void {
  if (readSeparator(reader, line)) return;
  const kind = kindOfLine(line);
  unitFor(reader, { kind, line }).lines.push(
    kind === 'quote' ? line.replace(QUOTE_MARK, '') : line,
  );
}

function rawUnitsOf(answer: string): { units: RawUnit[]; leftOut: boolean } {
  const withoutFences = answer.replace(FENCE, '\n\n');
  const reader: UnitReader = {
    units: [],
    current: null,
    headingBefore: false,
    leftOut: withoutFences !== answer,
  };
  for (const line of withoutFences.split('\n')) readLine(reader, line);
  closeUnit(reader);
  return { units: reader.units, leftOut: reader.leftOut };
}

function endedThought(text: string): string {
  return ENDS_A_THOUGHT.test(text) ? text : `${text}.`;
}

type BlockKind = 'paragraph' | 'list' | 'quote';

interface SpokenBlock {
  kind: BlockKind;
  units: string[];
}

interface SpokenBlocks {
  blocks: SpokenBlock[];
  leftOut: boolean;
}

function withoutTrailingItemMarks(text: string): string {
  let end = text.length;
  while (end > 0 && TRAILING_ITEM_MARKS.has(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

function spokenUnit(unit: RawUnit): { text: string; leftOut: boolean } {
  const read = readable(unit.lines.join('\n'));
  if (read.text === '') return read;
  const text = unit.kind === 'item' ? withoutTrailingItemMarks(read.text) : read.text;
  return { text: endedThought(text), leftOut: read.leftOut };
}

function spokenBlocksOf(answer: string): SpokenBlocks {
  const raw = rawUnitsOf(answer);
  let leftOut = raw.leftOut;
  const blocks: SpokenBlock[] = [];
  let previous: RawUnit | null = null;
  for (const unit of raw.units) {
    const { text, leftOut: unitLeftOut } = spokenUnit(unit);
    if (unitLeftOut) leftOut = true;
    if (text === '') continue;
    const last = blocks.at(-1);
    const sameList = unit.kind === 'item' && previous?.kind === 'item' && !unit.afterHeading;
    if (sameList && last !== undefined) last.units.push(text);
    else blocks.push({ kind: unit.kind === 'item' ? 'list' : unit.kind, units: [text] });
    previous = unit;
  }
  return { blocks, leftOut };
}

function unitsOf(blocks: readonly SpokenBlock[]): string[] {
  return blocks.flatMap((block) => block.units);
}

function textOf(block: SpokenBlock): string {
  return block.units.join(' ');
}

interface Thought {
  text: string;
  beforeLead: string;
}

function thoughtsOf(blocks: readonly SpokenBlock[]): Thought[] {
  const thoughts: Thought[] = [];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (block === undefined) continue;
    const text = textOf(block);
    const next = blocks[index + 1];
    if (!text.endsWith(':')) thoughts.push({ text, beforeLead: '' });
    else if (next === undefined) thoughts.push({ text: `${text.slice(0, -1)}.`, beforeLead: '' });
    else {
      const beforeLead = sentencesOf(text).slice(0, -1).join(' ');
      thoughts.push({ text: `${text} ${textOf(next)}`, beforeLead });
      index += 1;
    }
  }
  return thoughts;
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
  return lastQuestionIn(unitsOf(spokenBlocksOf(answer).blocks));
}

function firstThoughtOverTheCeiling(thought: Thought, budget: number): string {
  const opening = thought.beforeLead === '' ? thought.text : thought.beforeLead;
  return wholeSentencesWithin(opening, budget);
}

interface KeptThoughts {
  text: string;
  cut: boolean;
  rest: readonly Thought[];
}

function thoughtsWithin(thoughts: readonly Thought[], budget: number): KeptThoughts {
  const [first, ...others] = thoughts;
  if (first === undefined) return { text: '', cut: false, rest: [] };
  if (first.text.length > SPOKEN_CEILING) {
    return { text: firstThoughtOverTheCeiling(first, budget), cut: true, rest: others };
  }
  let text = first.text;
  for (const [index, thought] of others.entries()) {
    const joined = `${text} ${thought.text}`;
    if (text.length >= budget || joined.length > SPOKEN_CEILING) {
      return { text, cut: false, rest: others.slice(index) };
    }
    text = joined;
  }
  return { text, cut: false, rest: [] };
}

export function spokenFallback(answer: string, budget = SPOKEN_BUDGET): SpokenPart {
  const { blocks, leftOut: dropped } = spokenBlocksOf(answer);
  const kept = thoughtsWithin(thoughtsOf(blocks), budget);
  const question = lastQuestionIn(unitsOf(blocks));
  const askedAtTheEnd = question !== null && !kept.text.includes(question);
  const leftOut =
    dropped || kept.cut || kept.rest.some((thought) => !askedAtTheEnd || thought.text !== question);
  const text = askedAtTheEnd ? `${kept.text} ${question}`.trim() : kept.text;
  return { text, leftOut };
}

interface AnswerShape {
  prose: string;
  structure: string;
}

function tableRowsOf(answer: string): string[] {
  return answer
    .replace(FENCE, '\n')
    .split('\n')
    .filter((line) => TABLE_ROW.test(line));
}

function shapeOf(answer: string): AnswerShape {
  const fences = answer.match(FENCE) ?? [];
  return {
    prose: unitsOf(spokenBlocksOf(answer).blocks).join(' '),
    structure: [...fences, ...tableRowsOf(answer)].join('\n'),
  };
}

function wordsIn(text: string): number {
  return (text.match(SPOKEN_WORD) ?? []).length;
}

export type SummaryReason = 'other_language' | 'long' | 'structure';

export function summaryReason(answer: string, language: SpeechLanguage): SummaryReason | null {
  if (writtenInAnotherLanguage(answer, language)) return 'other_language';
  const { prose, structure } = shapeOf(answer);
  if (prose.length > WHOLE_ANSWER_LENGTH) return 'long';
  return structure.length > prose.length ? 'structure' : null;
}

export function summaryWordLimit(answer: string, reason: SummaryReason): number {
  if (reason !== 'long') return SUMMARY_MAX_WORDS;
  const share = Math.ceil(wordsIn(shapeOf(answer).prose) * SUMMARY_SHARE_OF_THE_ANSWER);
  return Math.min(SUMMARY_MAX_WORDS, share);
}

function sizeOf(text: string): string {
  return `${String(text.length)} chars ${String(wordsIn(text))} words`;
}

function notShorter(text: string, answer: string): boolean {
  return text.length > shapeOf(answer).prose.length * SHORTER_SUMMARY_SHARE;
}

type SummaryRefusal =
  'empty' | 'too_long' | 'not_shorter' | 'other_language' | 'missing_question' | 'partial_list';

function comparable(text: string): string {
  return ` ${text.toLowerCase().replace(NOT_A_WORD, ' ').trim()} `;
}

export function namesPartOfAList(spoken: string, answer: string): boolean {
  const said = comparable(spoken);
  return spokenBlocksOf(answer).blocks.some((block) => {
    if (block.kind !== 'list' || block.units.length < PARTIAL_LIST_MIN_ITEMS) return false;
    const items = block.units
      .map((item) => comparable(item))
      .filter((item) => item.trim().length >= NAMED_ITEM_MIN_LENGTH);
    const named = items.filter((item) => said.includes(item)).length;
    return named >= PARTIAL_LIST_MIN_NAMED && named < items.length;
  });
}

function refusalOf(
  text: string,
  answered: { answer: string; language: SpeechLanguage },
): SummaryRefusal | null {
  if (text === '') return 'empty';
  const reason = summaryReason(answered.answer, answered.language);
  if (reason === 'long' && notShorter(text, answered.answer)) return 'not_shorter';
  if (text.length > SUMMARY_LENGTH_LIMIT) return 'too_long';
  const written = languageOfText(text);
  if (written !== null && written !== answered.language) return 'other_language';
  if (questionToTheOwner(answered.answer) !== null && !text.includes('?')) {
    return 'missing_question';
  }
  return namesPartOfAList(text, answered.answer) ? 'partial_list' : null;
}

export function acceptedSummary(
  summary: AnswerSummary | null,
  answered: { answer: string; language: SpeechLanguage },
): SpokenPart | null {
  if (summary === null) return null;
  const text = readable(summary.spoken).text;
  return refusalOf(text, answered) === null ? { text, leftOut: summary.leftOut } : null;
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
  const reason = summaryReason(answer, speech.language);
  if (reason === null) return spokenFallback(answer, WHOLE_ANSWER_LENGTH);
  return speech.canSummarize ? null : withoutSummary(answer, speech.language);
}

type SummaryMiss = 'timeout' | 'failed' | 'unreadable';

type AskedSummary =
  | { kind: 'summary'; summary: AnswerSummary }
  | { kind: 'missed'; miss: SummaryMiss; lateArrivalMs: Promise<number | null> | null };

async function askedSummary(
  request: AnswerSummaryRequest,
  summarize: SummarizeAnswer,
): Promise<AskedSummary> {
  try {
    const summary = await Promise.resolve().then(() => summarize(request));
    if (summary === null) return { kind: 'missed', miss: 'unreadable', lateArrivalMs: null };
    return { kind: 'summary', summary };
  } catch (error) {
    if (error instanceof SpokenSummaryTimedOut) {
      return { kind: 'missed', miss: 'timeout', lateArrivalMs: error.lateArrivalMs };
    }
    return { kind: 'missed', miss: 'failed', lateArrivalMs: null };
  }
}

function warnAboutTheLateReply(lateArrivalMs: Promise<number | null>, warn: Warn): void {
  void lateArrivalMs.then((arrivedMs) => {
    warn(
      arrivedMs === null
        ? 'spoken summary gave nothing after its wait'
        : `spoken summary arrived late, after ${String(Math.round(arrivedMs))} ms`,
    );
  });
}

interface SummarySpeech {
  language: SpeechLanguage;
  summarize: SummarizeAnswer;
  warn?: Warn;
  now?: () => number;
}

export async function summarizedFinalAnswer(
  answer: string,
  speech: SummarySpeech,
): Promise<SpokenPart> {
  const { language, summarize, warn = () => undefined, now = Date.now } = speech;
  const startedAt = now();
  const reason = summaryReason(answer, language) ?? 'long';
  const maxWords = summaryWordLimit(answer, reason);
  const asked = await askedSummary({ answer, language, maxWords }, summarize);
  const took = `after ${String(Math.round(now() - startedAt))} ms`;
  if (asked.kind === 'summary') {
    const text = readable(asked.summary.spoken).text;
    const refusal = refusalOf(text, { answer, language });
    if (refusal === null) {
      warn(
        `spoken summary used: ${reason}, ${sizeOf(shapeOf(answer).prose)} to ${sizeOf(text)} ${took}`,
      );
      return { text, leftOut: asked.summary.leftOut };
    }
    warn(`spoken summary not used: ${refusal} ${took}`);
  } else {
    warn(`spoken summary not used: ${asked.miss} ${took}`);
    if (asked.lateArrivalMs !== null) warnAboutTheLateReply(asked.lateArrivalMs, warn);
  }
  return withoutSummary(answer, language);
}
