import { closeSync, openSync, readSync, statSync } from 'node:fs';

export type PermissionAnswer = 'allowed' | 'refused' | 'left';

const REFUSED_BY_THE_PERSON = "The user doesn't want to proceed with this tool use.";
const INTERRUPTED_BY_THE_PERSON = '[Request interrupted by user';
const TAIL_BYTES = 256 * 1024; // 256 KB

interface Line {
  type?: unknown;
  isSidechain?: unknown;
  timestamp?: unknown;
  message?: { content?: unknown };
}

interface Block {
  type?: unknown;
  id?: unknown;
  name?: unknown;
  text?: unknown;
  tool_use_id?: unknown;
  content?: unknown;
}

function parsed(line: string): Line | null {
  try {
    const entry = JSON.parse(line) as unknown;
    return typeof entry === 'object' && entry !== null ? entry : null;
  } catch {
    return null;
  }
}

function blocksOf(entry: Line): Block[] {
  const content = entry.message?.content;
  return Array.isArray(content) ? (content as Block[]) : [];
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as Block[])
    .map((block) => (typeof block.text === 'string' ? block.text : ''))
    .join('\n');
}

function interrupted(blocks: Block[]): boolean {
  return blocks.some(
    (block) =>
      block.type === 'text' &&
      typeof block.text === 'string' &&
      block.text.trimStart().startsWith(INTERRUPTED_BY_THE_PERSON),
  );
}

function answerOfResults(
  blocks: Block[],
  { toolName, toolNames }: { toolName: string | null; toolNames: Map<string, string> },
): PermissionAnswer | null {
  const results = blocks.filter((block) => block.type === 'tool_result');
  const asked = results.find((block) => {
    const name = typeof block.tool_use_id === 'string' ? toolNames.get(block.tool_use_id) : null;
    return toolName === null || name === undefined || name === null || name === toolName;
  });
  if (asked === undefined) return null;
  return textOf(asked.content).trimStart().startsWith(REFUSED_BY_THE_PERSON)
    ? 'refused'
    : 'allowed';
}

function rememberToolNames(blocks: Block[], toolNames: Map<string, string>): void {
  for (const block of blocks) {
    if (block.type !== 'tool_use' || typeof block.id !== 'string') continue;
    if (typeof block.name === 'string') toolNames.set(block.id, block.name);
  }
}

export function permissionAnswerIn(
  transcript: string,
  { since, toolName }: { since: string; toolName: string | null },
): PermissionAnswer | null {
  const toolNames = new Map<string, string>();
  for (const line of transcript.split('\n')) {
    const entry = parsed(line);
    if (entry === null || entry.isSidechain === true) continue;
    const blocks = blocksOf(entry);
    if (entry.type === 'assistant') {
      rememberToolNames(blocks, toolNames);
      continue;
    }
    const at = typeof entry.timestamp === 'string' ? entry.timestamp : '';
    if (entry.type !== 'user' || at < since) continue;
    if (interrupted(blocks)) return 'left';
    const answer = answerOfResults(blocks, { toolName, toolNames });
    if (answer !== null) return answer;
  }
  return null;
}

function tailOf(path: string): string {
  const size = statSync(path).size;
  const start = Math.max(0, size - TAIL_BYTES);
  const buffer = Buffer.alloc(size - start);
  const descriptor = openSync(path, 'r');
  try {
    readSync(descriptor, buffer, 0, buffer.length, start);
  } finally {
    closeSync(descriptor);
  }
  const text = buffer.toString('utf8');
  return start === 0 ? text : text.slice(text.indexOf('\n') + 1);
}

export function readPermissionAnswer(
  path: string,
  wait: { since: string; toolName: string | null },
): PermissionAnswer | null {
  try {
    return permissionAnswerIn(tailOf(path), wait);
  } catch {
    return null;
  }
}
