import { existsSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { ToolAnswer } from '@crowd-control/assistant-brain';
import type { RunGit } from '../assistant-home.ts';
import type { CommandChannel } from './command-channel.ts';
import type { ProjectFolder } from './project-cards.ts';
import { opensShellMode, SHELL_MODE_REFUSED } from './shell-mode.ts';

const WORKTREE_LINE = /^worktree (.+)$/gmu;

export interface SessionLauncherOptions {
  projectsFolder: () => string;
  home: () => string;
  projects: () => ProjectFolder[];
  projectIdOf: (path: string) => string | null;
  accountFor: (projectId: string | null) => string | null;
  personSaid: () => string | null;
  commands: CommandChannel;
  git: RunGit;
}

export interface SessionRequest {
  project: string;
  worktree?: string;
  request: string;
}

function real(path: string): string {
  return existsSync(path) ? realpathSync(path) : resolve(path);
}

function refused(text: string): ToolAnswer {
  return { text, isError: true };
}

export function requestForTheSession(request: string, said: string | null): string {
  return said === null ? request : `${request}\n\nO que a pessoa disse: ${JSON.stringify(said)}`;
}

export function createSessionLauncher(options: SessionLauncherOptions) {
  async function worktreeOf(project: ProjectFolder, worktree: string): Promise<string | null> {
    const listed = await options
      .git(project.path, ['worktree', 'list', '--porcelain'])
      .catch(() => '');
    const paths = [...listed.matchAll(WORKTREE_LINE)].flatMap((match) => match[1] ?? []);
    return paths.find((path) => path === worktree || basename(path) === worktree) ?? null;
  }

  return async ({ project, worktree, request }: SessionRequest): Promise<ToolAnswer> => {
    if (opensShellMode(request)) return refused(SHELL_MODE_REFUSED);
    const root = real(options.projectsFolder());
    const asked = real(join(root, project));
    if (asked === root)
      return refused('A pasta dos projetos não é um projeto. Diga em qual projeto.');
    if (asked === real(options.home())) {
      return refused('A casa do assistente não é um projeto. Diga em qual projeto.');
    }
    const known = options.projects().find((candidate) => real(candidate.path) === asked);
    if (!known) {
      return refused(
        `${project} não é um projeto conhecido da pasta dos projetos. Abrir um agente fora dos projetos pede autorização e ainda não existe.`,
      );
    }
    const directory = worktree === undefined ? known.path : await worktreeOf(known, worktree);
    if (directory === null)
      return refused(`O projeto ${project} não tem a worktree ${String(worktree)}.`);
    const projectId = options.projectIdOf(known.path);
    const result = await options.commands.run({
      kind: 'open_session',
      projectId,
      directory,
      request: requestForTheSession(request, options.personSaid()),
      accountId: options.accountFor(projectId),
    });
    return result.outcome === 'done'
      ? { text: `Sessão aberta em ${directory}.`, isError: false }
      : refused(result.message ?? 'A sessão não abriu.');
  };
}
