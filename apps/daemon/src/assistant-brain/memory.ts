import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type RunGit, runGit } from '../assistant-home.ts';
import { Refused } from '../errors.ts';

export const MEMORY_INDEX_LINES = 150;
const MEMORY_INDEX_CHARS = 12_000;
const INDEX_FILE = 'MEMORY.md';
const NOTES_FOLDER = 'memory';
const SLUG_LENGTH = 50;
const COMMITTER = ['-c', 'user.name=Crowd Control', '-c', 'user.email=assistant@localhost'];
const CHANGE = /^memory: (?:write|correct|remove) /u;
const UNDONE = /^memory: undo ([0-9a-f]+)$/u;
const INDEX_LINE = /^- \[[^\]]*\]\(memory\/([a-z0-9-]+)\.md\)$/u;
const NOT_A_SLUG = /[^a-z0-9]+/gu;
const MEMORY_TITLE_CHARS = 80;
const LINK_MARKS = /[[\]()]/gu;
const SPACES = /\s+/gu;
const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;
const LAST_C1_CONTROL = 0x9f;
const UNTITLED = 'Nota';
const MARKS = /\p{M}/gu;

export interface MemoryOptions {
  home: () => string;
  mask: (text: string) => string;
  git?: RunGit;
}

export interface SpokenNote {
  title: string;
  quote: string;
  saidAt: string;
}

export interface Memory {
  index: () => string;
  read: (note: string) => string | null;
  write: (note: SpokenNote) => Promise<string>;
  correct: (note: string, words: Omit<SpokenNote, 'title'>) => Promise<string>;
  remove: (note: string) => Promise<string>;
  undo: () => Promise<string>;
}

function withoutEdgeHyphens(text: string): string {
  const start = text.startsWith('-') ? 1 : 0;
  const end = text.length > start && text.endsWith('-') ? text.length - 1 : text.length;
  return text.slice(start, end);
}

function withOneTrailingNewline(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end -= 1;
  return `${text.slice(0, end)}\n`;
}

export function slugOf(title: string): string {
  const slug = withoutEdgeHyphens(
    title.normalize('NFD').replace(MARKS, '').toLowerCase().replace(NOT_A_SLUG, '-'),
  ).slice(0, SLUG_LENGTH);
  return slug.length > 0 ? slug : 'nota';
}

function isControlCharacter(code: number): boolean {
  return code < FIRST_PRINTABLE || (code >= DELETE && code <= LAST_C1_CONTROL);
}

function singleLine(text: string): string {
  let plain = '';
  for (const character of text) {
    plain += isControlCharacter(character.codePointAt(0) ?? 0) ? ' ' : character;
  }
  return plain.replace(SPACES, ' ').trim();
}

function indexTitle(title: string): string {
  const plain = singleLine(title.replace(LINK_MARKS, ' ')).slice(0, MEMORY_TITLE_CHARS).trimEnd();
  return plain.length > 0 ? plain : UNTITLED;
}

function noteText({ title, quote, saidAt }: SpokenNote): string {
  return `# ${title}\n\n> ${quote}\n\nDito pela pessoa em ${saidAt}.\n`;
}

function freeSlug(base: string, taken: ReadonlySet<string>): string {
  let slug = base;
  let copy = 2;
  while (taken.has(slug)) {
    slug = `${base}-${String(copy)}`;
    copy += 1;
  }
  return slug;
}

function notesIn(index: string): string[] {
  return index.split('\n').flatMap((line) => INDEX_LINE.exec(line)?.[1] ?? []);
}

function overLimit(index: string): boolean {
  return (
    index.split('\n').filter((each) => INDEX_LINE.test(each)).length > MEMORY_INDEX_LINES ||
    index.length > MEMORY_INDEX_CHARS
  );
}

interface MemoryFiles {
  options: MemoryOptions;
  indexFile: () => string;
  noteFile: (note: string) => string;
  readIndex: () => string;
  commit: (message: string) => Promise<void>;
}

function memoryFiles(options: MemoryOptions): MemoryFiles {
  const git = options.git ?? runGit;
  const indexFile = () => join(options.home(), INDEX_FILE);
  return {
    options,
    indexFile,
    noteFile: (note) => join(options.home(), NOTES_FOLDER, `${slugOf(note)}.md`),
    readIndex: () => (existsSync(indexFile()) ? readFileSync(indexFile(), 'utf8') : ''),
    commit: async (message) => {
      const home = options.home();
      await git(home, ['add', '-A']);
      await git(home, [...COMMITTER, 'commit', '-q', '-m', message]);
    },
  };
}

async function writeNote(files: MemoryFiles, spoken: SpokenNote): Promise<string> {
  const { options } = files;
  const title = indexTitle(options.mask(spoken.title));
  const quote = singleLine(options.mask(spoken.quote));
  const index = files.readIndex();
  const slug = freeSlug(slugOf(title), new Set(notesIn(index)));
  const line = `- [${title}](${NOTES_FOLDER}/${slug}.md)`;
  const next = `${withOneTrailingNewline(index)}${line}\n`;
  if (overLimit(next)) {
    throw new Refused(
      `O índice da memória chegou ao limite (${String(MEMORY_INDEX_LINES)} memórias). Apague ou junte memórias antes de guardar outra.`,
    );
  }
  writeFileSync(files.noteFile(slug), noteText({ title, quote, saidAt: spoken.saidAt }));
  writeFileSync(files.indexFile(), next);
  await files.commit(`memory: write ${slug}`);
  return slug;
}

async function undoLast(files: MemoryFiles): Promise<string> {
  const git = files.options.git ?? runGit;
  const home = files.options.home();
  const log = await git(home, ['log', '--format=%H %s']);
  const commits = log
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => ({
      hash: line.slice(0, line.indexOf(' ')),
      subject: line.slice(line.indexOf(' ') + 1),
    }));
  const undone = new Set(commits.flatMap(({ subject }) => UNDONE.exec(subject)?.[1] ?? []));
  const last = commits.find(({ hash, subject }) => CHANGE.test(subject) && !undone.has(hash));
  if (!last) throw new Refused('Não há mudança da memória para desfazer.');
  try {
    await git(home, ['revert', '--no-commit', last.hash]);
  } catch {
    await git(home, ['revert', '--abort']).catch(() => '');
    throw new Refused(
      'Essa mudança não volta sozinha: uma mudança depois dela mexeu na mesma memória.',
    );
  }
  await files.commit(`memory: undo ${last.hash}`);
  return last.subject;
}

export function createMemory(options: MemoryOptions): Memory {
  const files = memoryFiles(options);
  const { noteFile, readIndex } = files;

  function known(note: string): string {
    const slug = slugOf(note);
    if (!notesIn(readIndex()).includes(slug)) throw new Refused(`Não há memória ${note}.`);
    return slug;
  }

  return {
    index: () => options.mask(readIndex()),
    read: (note) => {
      const file = noteFile(note);
      return existsSync(file) ? options.mask(readFileSync(file, 'utf8')) : null;
    },
    write: (spoken) => writeNote(files, spoken),
    correct: async (note, { quote, saidAt }) => {
      const slug = known(note);
      const title = /^# (.*)$/mu.exec(readFileSync(noteFile(slug), 'utf8'))?.[1] ?? slug;
      writeFileSync(
        noteFile(slug),
        noteText({ title, quote: singleLine(options.mask(quote)), saidAt }),
      );
      await files.commit(`memory: correct ${slug}`);
      return slug;
    },
    remove: async (note) => {
      const slug = known(note);
      rmSync(noteFile(slug), { force: true });
      const kept = readIndex()
        .split('\n')
        .filter((line) => INDEX_LINE.exec(line)?.[1] !== slug)
        .join('\n');
      writeFileSync(files.indexFile(), kept);
      await files.commit(`memory: remove ${slug}`);
      return slug;
    },
    undo: () => undoLast(files),
  };
}
