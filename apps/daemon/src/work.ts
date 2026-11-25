import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { snapshotOfCollected } from '@crowd-control/connector-skills-bridge';
import { type WorkResponse, type WorkSnapshot, workSnapshotSchema } from '@crowd-control/protocol';
import type { DaemonConfig } from './config.ts';
import { createSavedSnapshots } from './saved-snapshots.ts';
import {
  pythonRunner,
  type RunPython,
  type SkillFolders,
  skillDirectoryWith,
} from './skill-files.ts';

const QUEUE_SKILL = 'queue';
const COLLECT_SCRIPT = 'collect.py';
const COLLECTED_SOURCES = ['tasks', 'code'];
const COLLECT_TIMEOUT_MS = 1000 * 60 * 5; // 5 min
const TEAM_ADAPTER = join('.claude', 'projeto.json');

export class WorkCollectionFailed extends Error {}

export interface WorkReaderOptions {
  python: string;
  personalSkillsDirectory: string;
  snapshotsDirectory: string;
  now: () => Date;
  run?: RunPython;
}

export interface WorkReader {
  latest: (projectPath: string) => WorkResponse;
  refresh: (projectPath: string) => Promise<WorkResponse>;
  cardIsNow: (projectPath: string, key: string, status: string) => void;
}

export function queueSkillOf(folders: SkillFolders, projectPath: string): string | null {
  if (!existsSync(join(projectPath, TEAM_ADAPTER))) return null;
  return skillDirectoryWith(folders, projectPath, QUEUE_SKILL, COLLECT_SCRIPT);
}

export function workReaderOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory' | 'dataDirectory'>,
  now: () => Date,
): WorkReaderOptions {
  return {
    python: config.python,
    personalSkillsDirectory: config.personalSkillsDirectory,
    snapshotsDirectory: join(config.dataDirectory, 'work'),
    now,
  };
}

export function createWorkReader(options: WorkReaderOptions): WorkReader {
  const run = options.run ?? pythonRunner(options.python);
  const saved = createSavedSnapshots(options.snapshotsDirectory, workSnapshotSchema);
  const running = new Map<string, Promise<WorkResponse>>();

  async function collect(projectPath: string, skill: string): Promise<WorkResponse> {
    let snapshot: WorkSnapshot;
    try {
      const output = await run([join(skill, COLLECT_SCRIPT), ...COLLECTED_SOURCES], {
        cwd: projectPath,
        timeoutMs: COLLECT_TIMEOUT_MS,
      });
      snapshot = snapshotOfCollected(JSON.parse(output), options.now().toISOString());
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      throw new WorkCollectionFailed(`The queue skill did not answer as expected: ${reason}`, {
        cause: error,
      });
    }
    saved.keep(projectPath, snapshot);
    return { available: true, snapshot };
  }

  return {
    latest(projectPath) {
      return {
        available: queueSkillOf(options, projectPath) !== null,
        snapshot: saved.latest(projectPath),
      };
    },

    cardIsNow(projectPath, key, status) {
      const snapshot = saved.latest(projectPath);
      if (!snapshot) return;
      saved.keep(projectPath, {
        ...snapshot,
        items: snapshot.items.map((item) => (item.key === key ? { ...item, status } : item)),
      });
    },

    refresh(projectPath) {
      const skill = queueSkillOf(options, projectPath);
      if (!skill) return Promise.resolve({ available: false, snapshot: null });
      const inFlight = running.get(projectPath);
      if (inFlight) return inFlight;
      const started = collect(projectPath, skill).finally(() => {
        running.delete(projectPath);
      });
      running.set(projectPath, started);
      return started;
    },
  };
}
