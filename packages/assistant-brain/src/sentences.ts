const ENDINGS = new Set(['.', '!', '?', '…']);
const CLOSERS = new Set(['"', '”', '’', "'", ')', ']', '»']);
const MINIMUM_SENTENCE_CHARACTERS = 12;
const BULLET = /^[-*•]\s+/;
const WHITESPACE = /\s/;
const OPENING_MARKS = /^[("'“‘«[]+/;
const SINGLE_CAPITAL = /^\p{Lu}$/u;
const DIGITS = /^\d+$/;

const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'sr',
  'sra',
  'srta',
  'dr',
  'dra',
  'prof',
  'profa',
  'eng',
  'etc',
  'ex',
  'p.ex',
  'obs',
  'aprox',
  'nº',
  'pág',
  'págs',
  'vol',
  'cap',
  'art',
  'máx',
  'mín',
  'av',
  'tel',
  'vs',
  'cia',
  'ltda',
  'e.g',
  'i.e',
]);

export interface SentenceCutter {
  push(text: string): string[];
  flush(): string[];
  clear(): void;
}

function tidy(sentence: string): string {
  return sentence.replace(/\s+/g, ' ').trim().replace(BULLET, '');
}

function dotDoesNotEnd(segment: string, dot: number): boolean {
  const before = segment.slice(0, dot);
  const token = lastToken(before).replace(OPENING_MARKS, '');
  if (ABBREVIATIONS.has(token.toLowerCase())) return true;
  if (SINGLE_CAPITAL.test(token)) return true;
  return DIGITS.test(token) && before.trim() === token;
}

function lastToken(text: string): string {
  let start = text.length;
  while (start > 0 && !WHITESPACE.test(text.charAt(start - 1))) start -= 1;
  return text.slice(start);
}

function nextCut(buffer: string): { end: number; rest: number } | null {
  for (let index = 0; index < buffer.length; index += 1) {
    const character = buffer.charAt(index);
    if (character === '\n') {
      if (buffer.slice(0, index).trim().length > 0) return { end: index, rest: index + 1 };
      continue;
    }
    if (!ENDINGS.has(character)) continue;
    let last = index;
    while (ENDINGS.has(buffer.charAt(last + 1))) last += 1;
    while (CLOSERS.has(buffer.charAt(last + 1))) last += 1;
    if (last + 1 >= buffer.length) return null;
    const single = character === '.' && last === index;
    if (WHITESPACE.test(buffer.charAt(last + 1)) && !(single && dotDoesNotEnd(buffer, index))) {
      return { end: last + 1, rest: last + 1 };
    }
    index = last;
  }
  return null;
}

export function createSentenceCutter(): SentenceCutter {
  let buffer = '';
  let held = '';

  function joined(sentence: string): string {
    const whole = held ? `${held} ${sentence}` : sentence;
    held = '';
    return whole;
  }

  function release(sentence: string, closing: boolean): string[] {
    const whole = joined(sentence);
    if (!closing && whole.length < MINIMUM_SENTENCE_CHARACTERS) {
      held = whole;
      return [];
    }
    return [whole];
  }

  return {
    push(text) {
      buffer += text;
      const sentences: string[] = [];
      for (let cut = nextCut(buffer); cut !== null; cut = nextCut(buffer)) {
        const sentence = tidy(buffer.slice(0, cut.end));
        buffer = buffer.slice(cut.rest).replace(/^\s+/, '');
        if (sentence.length > 0) sentences.push(...release(sentence, false));
      }
      return sentences;
    },
    flush() {
      const rest = tidy(buffer);
      buffer = '';
      if (rest.length > 0) return release(rest, true);
      const left = held;
      held = '';
      return left ? [left] : [];
    },
    clear() {
      buffer = '';
      held = '';
    },
  };
}

export function cutSentences(text: string): string[] {
  const cutter = createSentenceCutter();
  return [...cutter.push(text), ...cutter.flush()];
}
