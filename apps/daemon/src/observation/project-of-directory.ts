import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

const GIT_ENTRY = '.git';
const WORKTREE_LINK = /^gitdir:\s*(\S.*)$/m;
const WORKTREES_FOLDER = `${sep}${GIT_ENTRY}${sep}worktrees${sep}`;

export interface KnownProject {
  id: string;
  path: string;
}

function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function isInside(directory: string, parent: string): boolean {
  return directory === parent || directory.startsWith(parent + sep);
}

function mainCheckoutOf(directory: string): string | null {
  let current = directory;
  for (;;) {
    const entry = join(current, GIT_ENTRY);
    if (existsSync(entry)) {
      if (!statSync(entry).isFile()) return null;
      const link = WORKTREE_LINK.exec(readFileSync(entry, 'utf8'))?.[1];
      if (!link) return null;
      const gitDirectory = resolve(current, link);
      const marker = gitDirectory.lastIndexOf(WORKTREES_FOLDER);
      return marker === -1 ? null : realOf(gitDirectory.slice(0, marker));
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function deepest(projects: KnownProject[]): KnownProject | null {
  return projects.toSorted((a, b) => b.path.length - a.path.length)[0] ?? null;
}

export function projectOfDirectory(
  directory: string,
  projects: readonly KnownProject[],
): KnownProject | null {
  const here = realOf(directory);
  const known = projects.map((project) => ({ ...project, path: realOf(project.path) }));
  const containing = deepest(known.filter((project) => isInside(here, project.path)));
  if (containing) return projects.find((project) => project.id === containing.id) ?? null;
  let main: string | null;
  try {
    main = mainCheckoutOf(here);
  } catch {
    return null;
  }
  return main === null ? null : (projects.find((project) => realOf(project.path) === main) ?? null);
}
