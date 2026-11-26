import { fileURLToPath } from 'node:url';
import {
  type BoardRulesResponse,
  boardRulesSchema,
  CARD_KEY_PATTERN,
  type CardReading,
  cardReadingSchema,
  type MoveCardBody,
  type MoveCheck,
  moveCheckSchema,
  type MoveOutcome,
  moveOutcomeSchema,
  type WorkItemHours,
  workItemHoursSchema,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { DaemonConfig } from './config.ts';
import { NotFound, Refused } from './session-manager.ts';
import { pythonRunner, type RunPython, skillDirectoryWith } from './skill-files.ts';
import { queueSkillOf, WorkCollectionFailed, type WorkReader } from './work.ts';

const BRIDGE_TIMEOUT_MS = 1000 * 90; // 90 s
const LOG_TIME_SKILL = 'log-time';
const LOG_TIME_SCRIPT = 'log_time.py';
const NO_HOURS: WorkItemHours = {
  available: false,
  card: null,
  entries: [],
  totalHours: 0,
  canDelete: false,
};

const failedSchema = z.object({ failed: z.string() });

export class BoardFailed extends WorkCollectionFailed {}

export interface BoardOptions {
  python: string;
  personalSkillsDirectory: string;
  bridgeScript: string;
  work: Pick<WorkReader, 'latest'>;
  run?: RunPython;
}

export interface Board {
  rules: (projectPath: string) => Promise<BoardRulesResponse>;
  read: (projectPath: string, key: string) => Promise<CardReading>;
  hours: (projectPath: string, key: string) => Promise<WorkItemHours>;
  checkMove: (projectPath: string, key: string, move: MoveCardBody) => Promise<MoveCheck>;
  move: (projectPath: string, key: string, move: MoveCardBody) => Promise<MoveOutcome>;
}

export function boardOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory'>,
  work: Pick<WorkReader, 'latest'>,
): BoardOptions {
  return {
    python: config.python,
    personalSkillsDirectory: config.personalSkillsDirectory,
    bridgeScript: fileURLToPath(new URL('../bridge/board_card.py', import.meta.url)),
    work,
  };
}

export function createBoard(options: BoardOptions): Board {
  const run = options.run ?? pythonRunner(options.python);
  const movesInFlight = new Map<string, Promise<MoveOutcome>>();

  async function ask<T>(
    projectPath: string,
    argumentsList: string[],
    schema: z.ZodType<T>,
  ): Promise<T> {
    let told: unknown;
    try {
      told = JSON.parse(
        await run(['-I', options.bridgeScript, ...argumentsList], {
          cwd: projectPath,
          timeoutMs: BRIDGE_TIMEOUT_MS,
        }),
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      throw new BoardFailed(`The queue skill did not answer as expected: ${reason}`, {
        cause: error,
      });
    }
    const failed = failedSchema.safeParse(told);
    if (failed.success) throw new BoardFailed(failed.data.failed);
    const parsed = schema.safeParse(told);
    if (!parsed.success) {
      throw new BoardFailed('The queue skill answered in a format the panel does not know.', {
        cause: parsed.error,
      });
    }
    return parsed.data;
  }

  function skillFor(projectPath: string, key: string): string {
    if (!CARD_KEY_PATTERN.test(key)) throw new NotFound('card');
    const skill = queueSkillOf(options, projectPath);
    if (!skill) throw new NotFound('queue skill');
    return skill;
  }

  function knownColumns(projectPath: string): string {
    const { snapshot } = options.work.latest(projectPath);
    return JSON.stringify({
      columns: snapshot?.board.columns ?? [],
      seen: [...new Set((snapshot?.items ?? []).map((item) => item.status))],
    });
  }

  async function moveNow(projectPath: string, key: string, move: MoveCardBody) {
    return ask(
      projectPath,
      [skillFor(projectPath, key), 'move', knownColumns(projectPath), key, move.from, move.to],
      moveOutcomeSchema,
    );
  }

  return {
    async rules(projectPath) {
      const skill = queueSkillOf(options, projectPath);
      if (!skill) return { available: false, rules: null };
      const rules = await ask(
        projectPath,
        [skill, 'rules', knownColumns(projectPath)],
        boardRulesSchema,
      );
      return { available: true, rules };
    },

    async read(projectPath, key) {
      return ask(projectPath, [skillFor(projectPath, key), 'item', key], cardReadingSchema);
    },

    async hours(projectPath, key) {
      const skill = skillFor(projectPath, key);
      const logTime = skillDirectoryWith(options, projectPath, LOG_TIME_SKILL, LOG_TIME_SCRIPT);
      if (!logTime) return NO_HOURS;
      return ask(projectPath, [skill, 'hours', logTime, key], workItemHoursSchema);
    },

    async checkMove(projectPath, key, move) {
      return ask(
        projectPath,
        [skillFor(projectPath, key), 'check', knownColumns(projectPath), key, move.from, move.to],
        moveCheckSchema,
      );
    },

    move(projectPath, key, move) {
      const card = `${projectPath}\u0000${key}`;
      const inFlight = movesInFlight.get(card);
      if (inFlight) {
        return Promise.reject(new Refused('This card is already being moved.'));
      }
      const started = moveNow(projectPath, key, move).finally(() => {
        movesInFlight.delete(card);
      });
      movesInFlight.set(card, started);
      return started;
    },
  };
}
