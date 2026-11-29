import {
  type Dirent,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { PathFacts } from '@crowd-control/assistant-gate';
import type { SecretFileMode } from '@crowd-control/protocol';
import { Refused } from '../errors.ts';
import {
  isInside,
  isSecretFile,
  isSecretFolder,
  parseEnv,
  type SecretPlaces,
  secretValuesOf,
} from './secret-files.ts';
import type { SecretMask } from './secret-mask.ts';

const MAX_FILE_BYTES = 1_000_000;
export const MAX_LINES = 200;
const MAX_CHARS = 20_000;
const MAX_ENTRIES = 200;
const MAX_DEPTH = 6;
const MAX_VISITED = 2_000;
export const MAX_RESULTS = 50;
const MAX_SEARCH_BYTES = 512_000;
const MAX_MATCH_CHARS = 200;
const BINARY_PROBE_BYTES = 8_000;
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.turbo',
  '.next',
]);
const ENV_FILE = /^\.env(?:\.(?!example$|sample$|template$|dist$).+)?$/u;

export interface ProjectFilesOptions {
  projectsFolder: () => string;
  dataDirectory: string;
  homeDirectory?: string;
  secretMode: (project: string) => SecretFileMode;
  mask: Pick<SecretMask, 'remember'>;
}

export interface ResolvedPath extends PathFacts {
  path: string;
  project: string | null;
}

export interface ProjectFiles {
  resolve: (path: string) => ResolvedPath;
  readFile: (input: { path: string; fromLine?: number; toLine?: number }) => string;
  listFolder: (path: string) => string;
  search: (input: { path: string; name?: string; content?: string }) => string;
  envNames: (project: string) => string;
}

const HARNESS_MEMORY = join('docs', 'assistant', 'sim.json');
export const HARNESS_MEMORY_REFUSED =
  'Este arquivo é a memória de quem edita o assistente: o que cada mudança nas regras dele previu e mediu. O próprio assistente não lê, para não ajustar o que faz pelo que mediram dele.';

function isHarnessMemory(path: string): boolean {
  return path === HARNESS_MEMORY || path.endsWith(`${sep}${HARNESS_MEMORY}`);
}

function isBinary(bytes: Buffer): boolean {
  return bytes.subarray(0, BINARY_PROBE_BYTES).includes(0);
}

function realOrResolved(path: string): string {
  return existsSync(path) ? realpathSync(path) : resolve(path);
}

interface Walk {
  seen: { count: number };
  secretPlaces: SecretPlaces;
  found: (path: string, entry: Dirent) => boolean;
}

function visit(folder: string, { depth, walk }: { depth: number; walk: Walk }): void {
  const { seen, secretPlaces, found } = walk;
  if (depth > MAX_DEPTH) return;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (seen.count >= MAX_VISITED) return;
    seen.count += 1;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name) && !isSecretFolder(path, secretPlaces)) {
        visit(path, { depth: depth + 1, walk });
      }
    } else if (entry.isFile() && found(path, entry)) {
      return;
    }
  }
}

interface FilesContext {
  options: ProjectFilesOptions;
  root: () => string;
  places: () => SecretPlaces;
  resolvePath: (path: string) => ResolvedPath;
  allowed: (path: string) => ResolvedPath;
}

function createContext(options: ProjectFilesOptions): FilesContext {
  const root = () => realOrResolved(options.projectsFolder());
  const places = (): SecretPlaces => ({
    dataDirectory: realOrResolved(options.dataDirectory),
    homeDirectory: realOrResolved(options.homeDirectory ?? homedir()),
  });
  const resolvePath = (path: string): ResolvedPath => {
    const base = root();
    const target = realOrResolved(isAbsolute(path) ? path : join(base, path));
    const insideProjects = isInside(base, target);
    const project = insideProjects ? (relative(base, target).split('/')[0] ?? '') || null : null;
    const secret = isSecretFile(target, places());
    const secretReadable = project !== null && options.secretMode(project) === 'read';
    return { path: target, project, insideProjects, secret, secretReadable };
  };
  const allowed = (path: string): ResolvedPath => {
    const found = resolvePath(path);
    if (found.secret && !(found.secretReadable && found.insideProjects)) {
      throw new Refused('Este é um arquivo de segredo: use os nomes das chaves, não o conteúdo.');
    }
    if (!existsSync(found.path)) throw new Refused(`Não existe: ${path}.`);
    return found;
  };
  return { options, root, places, resolvePath, allowed };
}

function readProjectFile(
  context: FilesContext,
  { path, fromLine = 1, toLine }: Parameters<ProjectFiles['readFile']>[0],
): string {
  const found = context.allowed(path);
  if (isHarnessMemory(found.path)) throw new Refused(HARNESS_MEMORY_REFUSED);
  const size = statSync(found.path).size;
  if (size > MAX_FILE_BYTES)
    throw new Refused(`O arquivo tem ${String(size)} bytes, acima do limite.`);
  const bytes = readFileSync(found.path);
  if (isBinary(bytes)) return 'Arquivo binário: não é lido como texto.';
  const text = bytes.toString('utf8');
  if (found.secret) context.options.mask.remember(secretValuesOf(found.path, text));
  const lines = text.split('\n');
  const last = Math.min(toLine ?? fromLine + MAX_LINES - 1, fromLine + MAX_LINES - 1, lines.length);
  const shown = lines
    .slice(fromLine - 1, last)
    .map((line, at) => `${String(fromLine + at)}: ${line}`)
    .join('\n')
    .slice(0, MAX_CHARS);
  return `${shown}\n[linhas ${String(fromLine)} a ${String(last)} de ${String(lines.length)}]`;
}

function listProjectFolder(context: FilesContext, path: string): string {
  const found = context.allowed(path);
  const entries = readdirSync(found.path, { withFileTypes: true })
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort();
  const shown = entries.slice(0, MAX_ENTRIES).join('\n');
  return entries.length > MAX_ENTRIES
    ? `${shown}\n[mais ${String(entries.length - MAX_ENTRIES)} itens]`
    : shown;
}

interface ContentSearch {
  base: string;
  secretPlaces: SecretPlaces;
  wantedText: string;
  results: string[];
}

function searchContent(search: ContentSearch, file: string): void {
  const { base, secretPlaces, wantedText, results } = search;
  if (
    isSecretFile(file, secretPlaces) ||
    isHarnessMemory(file) ||
    statSync(file).size > MAX_SEARCH_BYTES
  )
    return;
  const bytes = readFileSync(file);
  if (isBinary(bytes)) return;
  bytes
    .toString('utf8')
    .split('\n')
    .forEach((line, at) => {
      if (results.length < MAX_RESULTS && line.toLowerCase().includes(wantedText)) {
        results.push(
          `${relative(base, file)}:${String(at + 1)}: ${line.trim().slice(0, MAX_MATCH_CHARS)}`,
        );
      }
    });
}

function searchProject(
  context: FilesContext,
  { path, name, content }: Parameters<ProjectFiles['search']>[0],
): string {
  const found = context.allowed(path);
  if (name === undefined && content === undefined) {
    throw new Refused('Diga o nome ou o texto a procurar.');
  }
  const results: string[] = [];
  const wantedName = name?.toLowerCase();
  const wantedText = content?.toLowerCase();
  const base = context.root();
  const secretPlaces = context.places();
  const matches = (file: string, entry: Dirent): boolean => {
    if (results.length >= MAX_RESULTS) return true;
    if (wantedName !== undefined && !entry.name.toLowerCase().includes(wantedName)) return false;
    if (wantedText === undefined) results.push(relative(base, file));
    else searchContent({ base, secretPlaces, wantedText, results }, file);
    return results.length >= MAX_RESULTS;
  };
  visit(found.path, { depth: 0, walk: { seen: { count: 0 }, secretPlaces, found: matches } });
  return results.length > 0 ? results.join('\n') : 'Nada encontrado.';
}

function envNamesOf(context: FilesContext, project: string): string {
  const folder = join(context.root(), project);
  if (!isInside(context.root(), realOrResolved(folder)) || !existsSync(folder)) {
    throw new Refused(`Não há projeto ${project} na pasta dos projetos.`);
  }
  const files = readdirSync(folder)
    .filter((entry) => ENV_FILE.test(entry))
    .sort();
  if (files.length === 0) return 'O projeto não tem arquivo de ambiente.';
  return files
    .map((file) => {
      const keys = parseEnv(readFileSync(join(folder, file), 'utf8')).map((entry) => entry.key);
      return `${file}: ${keys.length > 0 ? keys.join(', ') : 'sem chaves'}`;
    })
    .join('\n');
}

export function createProjectFiles(options: ProjectFilesOptions): ProjectFiles {
  const context = createContext(options);
  return {
    resolve: context.resolvePath,
    readFile: (input) => readProjectFile(context, input),
    listFolder: (path) => listProjectFolder(context, path),
    search: (input) => searchProject(context, input),
    envNames: (project) => envNamesOf(context, project),
  };
}
