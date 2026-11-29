import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import type { RuleFileHeadings } from '@crowd-control/assistant-brain';
import { Refused } from '../errors.ts';

const OWNER_RULES_CHARS = 20_000;
const PROJECT_MEMORY_INDEX_CHARS = 4_000;
const RULE_FILES = 40;
const HEADINGS_PER_FILE = 10;
const HEADING_CHARS = 120;
export const WRITING_RULES_CHARS = 6_000;
const NOT_SLUG = /[^A-Za-z0-9-]/gu;
const HEADING = /^#{1,6}\s(.*)$/u;
const ITEM = /^(?:[-*]|\d+\.)\s/u;
const RULE_FOLDERS = ['.claude/rules', 'docs/rules'];
const NOTE_FILE = /^[\w.-]+\.md$/u;
const WRITING_WORDS = [
  /outras? pessoas?|para pessoas|se escreve|nome de pessoa|citar pessoa/iu,
  /descri[çc][ãa]o|mensage[mn]|t[íi]tulo|thread/iu,
  /\bPR\b|\bMR\b|\bcommit|e-?mail|writing|description/iu,
];

function aboutWriting(text: string): boolean {
  return WRITING_WORDS.some((words) => words.test(text));
}

export function bounded(path: string, limit: number): string | null {
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  return text.length > limit ? `${text.slice(0, limit)}\n[cortado]` : text;
}

export function claudeProjectSlug(path: string): string {
  return path.replace(NOT_SLUG, '-');
}

export function claudeMemoryFolder(configDirectory: string, projectPath: string): string {
  const real = existsSync(projectPath) ? realpathSync(projectPath) : projectPath;
  return join(configDirectory, 'projects', claudeProjectSlug(real), 'memory');
}

export function claudeMemoryIndex(configDirectory: string, projectPath: string): string | null {
  return bounded(
    join(claudeMemoryFolder(configDirectory, projectPath), 'MEMORY.md'),
    PROJECT_MEMORY_INDEX_CHARS,
  );
}

export interface ClaudeProject {
  configDirectory: string;
  projectPath: string;
}

export function claudeMemoryNote(
  { configDirectory, projectPath }: ClaudeProject,
  file: string,
): string {
  if (!NOTE_FILE.test(file))
    throw new Refused('Diga só o nome do arquivo da nota, terminado em .md.');
  const text = bounded(
    join(claudeMemoryFolder(configDirectory, projectPath), file),
    OWNER_RULES_CHARS,
  );
  if (text === null) throw new Refused(`A memória do projeto não tem ${file}.`);
  return text;
}

export function ownerRules(configDirectory: string): string | null {
  return bounded(join(configDirectory, 'CLAUDE.md'), OWNER_RULES_CHARS);
}

export function ruleFileHeadings(projectPath: string): RuleFileHeadings[] {
  return RULE_FOLDERS.flatMap((folder) => {
    const path = join(projectPath, folder);
    if (!existsSync(path)) return [];
    return readdirSync(path)
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => ({
        file: relative(projectPath, join(path, name)),
        headings: readFileSync(join(path, name), 'utf8')
          .split('\n')
          .flatMap((line) => HEADING.exec(line)?.[1]?.trim().slice(0, HEADING_CHARS) ?? [])
          .slice(0, HEADINGS_PER_FILE),
      }));
  }).slice(0, RULE_FILES);
}

function blocks(markdown: string): { heading: string; lines: string[] }[] {
  const sections: { heading: string; lines: string[] }[] = [{ heading: '', lines: [] }];
  for (const line of markdown.split('\n')) {
    if (HEADING.test(line)) sections.push({ heading: line, lines: [] });
    else sections.at(-1)?.lines.push(line);
  }
  return sections;
}

function items(lines: readonly string[]): string[] {
  const found: string[] = [];
  for (const line of lines) {
    if (ITEM.test(line)) found.push(line);
    else if (line.startsWith(' ') && found.length > 0) found.push(`${found.pop() ?? ''}\n${line}`);
    else if (line.trim().length === 0) found.push('');
  }
  return found.filter((item) => item.length > 0);
}

export function writingRulesIn(markdown: string, source: string): string | null {
  const kept = blocks(markdown).flatMap((section) => {
    if (section.heading !== '' && aboutWriting(section.heading)) {
      return [[section.heading, ...section.lines].join('\n').trim()];
    }
    return items(section.lines).filter((item) => aboutWriting(item));
  });
  if (kept.length === 0) return null;
  const text = kept.join('\n\n');
  const cut =
    text.length > WRITING_RULES_CHARS ? `${text.slice(0, WRITING_RULES_CHARS)}\n[cortado]` : text;
  return `De ${source}:\n${cut}`;
}

export function projectWritingRules(projectPath: string): string[] {
  return ['CLAUDE.md', 'CLAUDE.local.md'].flatMap((file) => {
    const text = bounded(join(projectPath, file), OWNER_RULES_CHARS);
    const rules = text === null ? null : writingRulesIn(text, `${basename(projectPath)}/${file}`);
    return rules === null ? [] : [rules];
  });
}
