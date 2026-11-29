export const SPOKEN_TEXT_CHARS = 80;
const RAW_MARKS = /[{}[\]"<>\\]/g;
const LONG_NUMBER = /\d{4,}/g;
const SPACES = /\s+/g;
const WORD_JOINERS = /[_-]+/g;
const ELLIPSIS = '…';

export function speakable(text: string): string {
  return text.replace(RAW_MARKS, ' ').replace(LONG_NUMBER, 'um número').replace(SPACES, ' ').trim();
}

export function spokenText(text: string): string {
  const plain = speakable(text);
  if (plain.length <= SPOKEN_TEXT_CHARS) return `“${plain}”`;
  return `“${plain.slice(0, SPOKEN_TEXT_CHARS).trimEnd()}${ELLIPSIS}”`;
}

export function spokenName(name: string): string {
  return speakable(name.replace(WORD_JOINERS, ' '));
}

export function lastPathPart(path: string): string {
  const parts = path.split('/').filter((part) => part.length > 0);
  return parts.at(-1) ?? path;
}
