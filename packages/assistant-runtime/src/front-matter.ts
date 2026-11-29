const FENCE = '---';
const LINE_BREAK = /\r?\n/u;

export type FrontMatterChanges = Readonly<Record<string, string>>;

function lineBreakOf(source: string): string {
  return source.includes('\r\n') ? '\r\n' : '\n';
}

function keyOf(line: string): string | null {
  const match = /^\s*([^:#\s][^:]*):/u.exec(line);
  return match ? (match[1] ?? '').trim().toLowerCase() : null;
}

export function withFrontMatter(source: string, changes: FrontMatterChanges): string {
  const entries = Object.entries(changes);
  if (entries.length === 0) return source;
  const breakText = lineBreakOf(source);
  const bom = source.startsWith('﻿') ? '﻿' : '';
  const lines = source.slice(bom.length).split(LINE_BREAK);
  const opening = lines.findIndex((line) => line.trim() !== '');
  const closing =
    opening === -1 || lines[opening]?.trim() !== FENCE
      ? -1
      : lines.findIndex((line, index) => index > opening && line.trim() === FENCE);
  if (closing === -1) {
    const header = [FENCE, ...entries.map(([key, value]) => `${key}: ${value}`), FENCE];
    return `${bom}${header.join(breakText)}${breakText}${source.slice(bom.length)}`;
  }
  const pending = new Map(entries.map(([key, value]) => [key.toLowerCase(), [key, value]]));
  const header = lines.slice(opening + 1, closing).map((line) => {
    const key = keyOf(line);
    const change = key === null ? undefined : pending.get(key);
    if (change === undefined) return line;
    pending.delete(key ?? '');
    const indent = /^\s*/u.exec(line)?.[0] ?? '';
    const name = line.slice(indent.length, line.indexOf(':'));
    return `${indent}${name}: ${change[1] ?? ''}`;
  });
  const added = [...pending.values()].map(([key, value]) => `${key ?? ''}: ${value ?? ''}`);
  const rebuilt = [...lines.slice(0, opening + 1), ...header, ...added, ...lines.slice(closing)];
  return `${bom}${rebuilt.join(breakText)}`;
}

export function withBody(source: string, body: string): string {
  const breakText = lineBreakOf(source);
  const bom = source.startsWith('﻿') ? '﻿' : '';
  const lines = source.slice(bom.length).split(LINE_BREAK);
  const opening = lines.findIndex((line) => line.trim() !== '');
  const closing =
    opening === -1 || lines[opening]?.trim() !== FENCE
      ? -1
      : lines.findIndex((line, index) => index > opening && line.trim() === FENCE);
  const text = body.trim().split(LINE_BREAK).join(breakText);
  if (closing === -1) return `${bom}${text}${breakText}`;
  const header = lines.slice(0, closing + 1).join(breakText);
  return `${bom}${header}${breakText}${breakText}${text}${breakText}`;
}
