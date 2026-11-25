import { execFile } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  pruneActionSchema,
  type PruneResponse,
  type Worktree,
  type WorktreesResponse,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { DaemonConfig } from '../config.ts';
import { pythonRunner, type RunPython, skillDirectoryWith } from '../skill-files.ts';

const QUEUE_SKILL = 'queue';
const PRUNE_SCRIPT = 'prune_worktrees.py';
const PRUNE_TIMEOUT_MS = 1000 * 60 * 2; // 2 min
const GIT_TIMEOUT_MS = 1000 * 20; // 20 s
const GIT_OUTPUT_LIMIT = 8 * 1024 * 1024; // 8 MB
const READ_AT_ONCE = 6;
const BRANCH_PREFIX = 'refs/heads/';
const QUIET_GIT = ['--no-optional-locks', '-c', 'core.fsmonitor=false'];

type WorktreeDetails = Pick<Worktree, 'state' | 'changedFiles' | 'lastCommitAt'>;

const UNREADABLE: WorktreeDetails = { state: 'unknown', changedFiles: 0, lastCommitAt: null };

export class WorktreesFailed extends Error {}
export class PruneRefused extends Error {}

export type RunGit = (directory: string, argumentsList: string[]) => Promise<string>;

export interface WorktreeReaderOptions {
  python: string;
  personalSkillsDirectory: string;
  sessionsIn: (directory: string) => string[];
  run?: RunPython;
  git?: RunGit;
}

export interface WorktreeReader {
  list: (projectPath: string) => Promise<WorktreesResponse>;
  find: (projectPath: string, path: string) => Promise<Worktree | null>;
  prunePlan: (projectPath: string) => Promise<PruneResponse>;
  prune: (projectPath: string, paths: string[]) => Promise<PruneResponse>;
}

const pruneOutputSchema = z.object({
  applied: z.boolean(),
  worktrees: z.array(
    z.object({
      path: z.string(),
      branch: z.string().nullable(),
      head: z.string().nullable(),
      action: pruneActionSchema,
      reason: z.string(),
      backup: z.string().nullish(),
      archive: z.string().nullish(),
    }),
  ),
});

interface Listed {
  path: string;
  head: string | null;
  branch: string | null;
  locked: boolean;
  missing: boolean;
}

export const runGit: RunGit = (directory, argumentsList) =>
  new Promise((resolve, reject) => {
    execFile(
      'git',
      [...QUIET_GIT, '-C', directory, ...argumentsList],
      { timeout: GIT_TIMEOUT_MS, maxBuffer: GIT_OUTPUT_LIMIT, encoding: 'utf8' },
      (error, stdout) => {
        if (error) reject(new Error(error.message, { cause: error }));
        else resolve(stdout);
      },
    );
  });

export function worktreeReaderOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory'>,
  sessionsIn: WorktreeReaderOptions['sessionsIn'],
): WorktreeReaderOptions {
  return {
    python: config.python,
    personalSkillsDirectory: config.personalSkillsDirectory,
    sessionsIn,
  };
}

export function parseWorktrees(output: string): Listed[] {
  return output
    .split(/\n{2,}/)
    .map((block) => block.split('\n').filter((line) => line.length > 0))
    .flatMap((lines) => {
      const valueOf = (key: string) =>
        lines.find((line) => line.startsWith(`${key} `))?.slice(key.length + 1) ?? null;
      const has = (key: string) => lines.some((line) => line === key || line.startsWith(`${key} `));
      const path = valueOf('worktree');
      if (path === null) return [];
      return [
        {
          path,
          head: valueOf('HEAD'),
          branch: valueOf('branch')?.replace(BRANCH_PREFIX, '') ?? null,
          locked: has('locked'),
          missing: has('prunable'),
        },
      ];
    });
}

function createdAtOf(path: string): string | null {
  try {
    return statSync(path).birthtime.toISOString();
  } catch {
    return null;
  }
}

function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += READ_AT_ONCE) {
    results.push(...(await Promise.all(items.slice(start, start + READ_AT_ONCE).map(work))));
  }
  return results;
}

export function createWorktreeReader(options: WorktreeReaderOptions): WorktreeReader {
  const run = options.run ?? pythonRunner(options.python);
  const git = options.git ?? runGit;

  function pruneSkill(projectPath: string): string | null {
    return skillDirectoryWith(options, projectPath, QUEUE_SKILL, PRUNE_SCRIPT);
  }

  async function listed(projectPath: string): Promise<Listed[] | null> {
    try {
      return parseWorktrees(await git(projectPath, ['worktree', 'list', '--porcelain']));
    } catch {
      return null;
    }
  }

  async function detailsOf(worktree: Listed): Promise<WorktreeDetails> {
    if (worktree.missing) return { ...UNREADABLE, state: 'missing' };
    try {
      const [status, commit] = await Promise.all([
        git(worktree.path, ['status', '--porcelain']),
        git(worktree.path, ['log', '-1', '--format=%cI']),
      ]);
      const changedFiles = status.split('\n').filter((line) => line.length > 0).length;
      return {
        state: changedFiles === 0 ? 'clean' : 'changed',
        changedFiles,
        lastCommitAt: commit.trim() || null,
      };
    } catch {
      return UNREADABLE;
    }
  }

  async function described(worktree: Listed, main: boolean): Promise<Worktree> {
    const { path, head, branch, locked } = worktree;
    return {
      path,
      main,
      branch,
      head,
      locked,
      createdAt: createdAtOf(path),
      sessionIds: options.sessionsIn(realOf(path)),
      ...(await detailsOf(worktree)),
    };
  }

  async function runPrune(projectPath: string, apply: boolean): Promise<PruneResponse> {
    const skill = pruneSkill(projectPath);
    if (!skill) throw new PruneRefused('this project has no skill to clean worktrees');
    try {
      const output = await run([join(skill, PRUNE_SCRIPT), ...(apply ? ['--apply'] : [])], {
        cwd: projectPath,
        timeoutMs: PRUNE_TIMEOUT_MS,
      });
      const { applied, worktrees } = pruneOutputSchema.parse(JSON.parse(output));
      return {
        applied,
        decisions: worktrees.map((decision) => ({
          ...decision,
          backup: decision.backup ?? null,
          archive: decision.archive ?? null,
        })),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      throw new WorktreesFailed(`The queue skill did not answer as expected: ${reason}`, {
        cause: error,
      });
    }
  }

  function goingAway(plan: PruneResponse): string[] {
    return plan.decisions
      .filter((decision) => decision.action !== 'keep')
      .map((decision) => decision.path)
      .sort();
  }

  return {
    async list(projectPath) {
      const worktrees = await listed(projectPath);
      if (!worktrees) return { available: false, worktrees: [], canPrune: false };
      const mainPath = worktrees[0]?.path;
      return {
        available: true,
        worktrees: await inBatches(worktrees, (worktree) =>
          described(worktree, worktree.path === mainPath),
        ),
        canPrune: pruneSkill(projectPath) !== null,
      };
    },

    async find(projectPath, path) {
      const worktrees = (await listed(projectPath)) ?? [];
      const found = worktrees.find((worktree) => worktree.path === path && !worktree.missing);
      return found ? described(found, found.path === worktrees[0]?.path) : null;
    },

    prunePlan: (projectPath) => runPrune(projectPath, false),

    async prune(projectPath, paths) {
      const plan = await runPrune(projectPath, false);
      const confirmed = [...paths].sort();
      if (goingAway(plan).join('\n') !== confirmed.join('\n')) {
        throw new PruneRefused('the list of worktrees changed since it was shown');
      }
      return runPrune(projectPath, true);
    },
  };
}
