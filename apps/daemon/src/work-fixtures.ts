import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BoardOptions } from './board.ts';
import { createWorkReader, type WorkReader } from './work.ts';

export const FIXTURE_TOKEN = 'fixture-board-token-0123456789';
export const COLLECTED_AT = '2026-11-25T12:00:00.000Z';

const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url));
const BOARD_BRIDGE = fileURLToPath(new URL('../bridge/board_card.py', import.meta.url));

interface FixtureAdapter {
  tasks?: Record<string, unknown>;
  time_tracking?: Record<string, unknown>;
}

export interface WorkProject {
  path: string;
  dataDirectory: string;
  personalSkillsDirectory: string;
  work: WorkReader;
  boardOptions: BoardOptions;
  mark: (name: string) => void;
  adapt: (change: FixtureAdapter) => void;
}

export function createWorkProject(): WorkProject {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-board-'));
  const path = join(root, 'project');
  const claude = join(path, '.claude');
  mkdirSync(join(claude, 'skills'), { recursive: true });
  for (const skill of ['queue', 'log-time']) {
    cpSync(join(FIXTURES, skill), join(claude, 'skills', skill), { recursive: true });
  }
  cpSync(join(FIXTURES, 'projeto.json'), join(claude, 'projeto.json'));
  cpSync(join(FIXTURES, 'deliveries.json'), join(claude, 'deliveries.json'));
  writeFileSync(join(path, '.env.fixture'), `BOARD_TOKEN=${FIXTURE_TOKEN}\n`);
  const personalSkillsDirectory = join(root, 'no-personal-skills');
  const dataDirectory = join(root, 'data');
  const work = createWorkReader({
    python: 'python3',
    personalSkillsDirectory,
    snapshotsDirectory: join(dataDirectory, 'work'),
    now: () => new Date(COLLECTED_AT),
  });
  return {
    path,
    dataDirectory,
    personalSkillsDirectory,
    work,
    boardOptions: {
      python: 'python3',
      personalSkillsDirectory,
      bridgeScript: BOARD_BRIDGE,
      work,
    },
    mark(name) {
      writeFileSync(join(claude, name), '');
    },
    adapt(change) {
      const file = join(claude, 'projeto.json');
      const adapter = JSON.parse(readFileSync(file, 'utf8')) as Required<FixtureAdapter>;
      writeFileSync(
        file,
        JSON.stringify({
          ...adapter,
          ...change,
          tasks: { ...adapter.tasks, ...change.tasks },
        }),
      );
    },
  };
}
