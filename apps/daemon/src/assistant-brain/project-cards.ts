import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { CardWriter, OwnerCardWriter, ProjectSources } from '@crowd-control/assistant-brain';
import { commitHomeChange, type RunGit, runGit } from '../assistant-home.ts';
import { Refused } from '../errors.ts';
import { bounded, claudeMemoryIndex, ownerRules, ruleFileHeadings } from './claude-rules.ts';

export const CLAUDE_MD_CHARS = 12_000;
const CLAUDE_LOCAL_MD_CHARS = 6_000;
const README_CHARS = 8_000;
const SKILL_NAMES = 60;
const PROJECT_MARKERS = ['.git', 'CLAUDE.md', '.claude'];
const READMES = ['README.md', 'README', 'readme.md', 'Readme.md'];
const CARDS_FOLDER = 'projects';
const SOURCES_LINE = /^sources: ([0-9a-f]{64})$/mu;
const FRONT_MATTER = /^---\n[\s\S]*?\n---\n/u;
const OWNER_CARD_FILE = 'owner-rules.md';

export interface ProjectFolder {
  name: string;
  path: string;
}

export interface ProjectCardsOptions {
  projectsFolder: () => string;
  home: () => string;
  writeCard: CardWriter;
  writeOwnerCard: OwnerCardWriter;
  claudeConfigDirectory: () => string;
  git?: RunGit;
}

export interface ProjectCards {
  projects: () => ProjectFolder[];
  index: () => string;
  read: (name: string) => Promise<string>;
  ownerCard: () => Promise<string | null>;
}

export function projectSources(project: ProjectFolder, configDirectory: string): ProjectSources {
  const readme = READMES.map((name) => join(project.path, name)).find((path) => existsSync(path));
  const skillsFolder = join(project.path, '.claude', 'skills');
  const skills = existsSync(skillsFolder)
    ? readdirSync(skillsFolder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
        .slice(0, SKILL_NAMES)
    : [];
  return {
    project: project.name,
    claudeMd: bounded(join(project.path, 'CLAUDE.md'), CLAUDE_MD_CHARS),
    claudeLocalMd: bounded(join(project.path, 'CLAUDE.local.md'), CLAUDE_LOCAL_MD_CHARS),
    readme: readme === undefined ? null : bounded(readme, README_CHARS),
    ruleFiles: ruleFileHeadings(project.path),
    memoryIndex: claudeMemoryIndex(configDirectory, project.path),
    skills,
  };
}

function sourcesHash(sources: object): string {
  return createHash('sha256').update(JSON.stringify(sources)).digest('hex');
}

interface StoredCard {
  file: string;
  sources: object;
  write: () => Promise<string | null>;
  message: string;
}

async function freshCard(
  { options, git }: { options: ProjectCardsOptions; git: RunGit },
  card: StoredCard,
): Promise<string | null> {
  const hash = sourcesHash(card.sources);
  const stored = existsSync(card.file) ? readFileSync(card.file, 'utf8') : null;
  if (stored !== null && SOURCES_LINE.exec(stored)?.[1] === hash) {
    return stored.replace(FRONT_MATTER, '');
  }
  const text = await card.write();
  if (text === null) return null;
  writeFileSync(card.file, `---\nsources: ${hash}\n---\n${text}\n`);
  await commitHomeChange({ home: options.home(), message: card.message }, git);
  return `${text}\n`;
}

function projectFolders(options: ProjectCardsOptions): ProjectFolder[] {
  const root = options.projectsFolder();
  if (!existsSync(root)) return [];
  const home = basename(options.home());
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== home)
    .map((entry) => ({ name: entry.name, path: join(root, entry.name) }))
    .filter((project) => PROJECT_MARKERS.some((marker) => existsSync(join(project.path, marker))))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function createProjectCards(options: ProjectCardsOptions): ProjectCards {
  const store = { options, git: options.git ?? runGit };
  const cardFile = (name: string) => join(options.home(), CARDS_FOLDER, `${name}.md`);
  const projects = () => projectFolders(options);

  return {
    projects,
    index: () => {
      const lines = projects().map((project) =>
        existsSync(cardFile(project.name))
          ? `- ${project.name}: cartão em projects/${project.name}.md`
          : `- ${project.name}: sem cartão ainda`,
      );
      return lines.length > 0 ? lines.join('\n') : 'Nenhum projeto na pasta dos projetos.';
    },
    read: async (name) => {
      const project = projects().find((candidate) => candidate.name === name);
      if (!project) throw new Refused(`Não há projeto ${name} na pasta dos projetos.`);
      const sources = projectSources(project, options.claudeConfigDirectory());
      const card = await freshCard(store, {
        file: cardFile(name),
        sources,
        write: () => options.writeCard(sources),
        message: `card: ${name}`,
      });
      if (card === null)
        throw new Refused(`O cartão do projeto ${name} não pôde ser escrito agora.`);
      return card;
    },
    ownerCard: async () => {
      const sources = { claudeMd: ownerRules(options.claudeConfigDirectory()) };
      if (sources.claudeMd === null) return null;
      return freshCard(store, {
        file: join(options.home(), OWNER_CARD_FILE),
        sources,
        write: () => options.writeOwnerCard(sources),
        message: 'card: owner rules',
      });
    },
  };
}
