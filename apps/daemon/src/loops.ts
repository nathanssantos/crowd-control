import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loopStatus } from '@crowd-control/core';
import {
  type LoopClosing,
  type LoopItemState,
  type LoopLedger,
  loopLedgerSchema,
  loopListingSchema,
  type LoopsResponse,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { DaemonConfig } from './config.ts';
import { pythonRunner, type RunPython, skillDirectoryWith } from './skill-files.ts';

const LOOP_SKILL = 'workflow-loop';
const LEDGER_SCRIPT = 'ledger.py';
const LEDGER_SUFFIX = '.md';
const SCOPE_PATTERN = /^\w[\w.-]*$/;
const ITEM_NUMBER_PATTERN = /^\d{1,6}$/;
const LEDGER_STATUS: Record<LoopClosing, string> = { done: 'DONE', paused: 'PAUSED' };
const refusedChangeSchema = z.object({ refused: z.string() });
const BRIDGE_TIMEOUT_MS = 1000 * 15; // 15 s

export class LoopNotFound extends Error {}
export class LoopSkillMissing extends Error {}
export class LoopBridgeFailed extends Error {}
export class LoopChangeRefused extends Error {}

export interface LoopReaderOptions {
  python: string;
  personalSkillsDirectory: string;
  bridgeScript: string;
  now: () => Date;
  run?: RunPython;
}

export interface LoopReader {
  list: (projectPath: string) => Promise<LoopsResponse>;
  read: (projectPath: string, scope: string) => Promise<LoopLedger>;
  markItem: (
    projectPath: string,
    scope: string,
    itemNumber: string,
    state: LoopItemState,
  ) => Promise<LoopLedger>;
  setStatus: (projectPath: string, scope: string, status: LoopClosing) => Promise<LoopLedger>;
  pause: (projectPath: string, scope: string, question: string) => Promise<LoopLedger>;
  resume: (projectPath: string, scope: string) => Promise<LoopLedger>;
  setMode: (projectPath: string, scope: string, mode: string) => Promise<LoopLedger>;
}

export function loopReaderOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory'>,
): LoopReaderOptions {
  return {
    python: config.python,
    personalSkillsDirectory: config.personalSkillsDirectory,
    bridgeScript: fileURLToPath(new URL('../bridge/loop_ledger.py', import.meta.url)),
    now: () => new Date(),
  };
}

export function createLoopReader(options: LoopReaderOptions): LoopReader {
  const run = options.run ?? pythonRunner(options.python);
  const bridge = (projectPath: string, argumentsList: string[]) =>
    run(['-I', options.bridgeScript, ...argumentsList], {
      cwd: projectPath,
      timeoutMs: BRIDGE_TIMEOUT_MS,
    });
  const listings = new Map<string, { signature: string; response: LoopsResponse }>();

  function skillDirectory(projectPath: string): string | null {
    return skillDirectoryWith(options, projectPath, LOOP_SKILL, LEDGER_SCRIPT);
  }

  function skillOf(projectPath: string, scope: string): string {
    if (!SCOPE_PATTERN.test(scope)) throw new LoopNotFound(scope);
    const skill = skillDirectory(projectPath);
    if (!skill) throw new LoopSkillMissing(projectPath);
    if (!existsSync(join(loopsDirectory(projectPath), scope + LEDGER_SUFFIX))) {
      throw new LoopNotFound(scope);
    }
    return skill;
  }

  async function changed(
    projectPath: string,
    scope: string,
    change: string[],
    now: Date,
  ): Promise<LoopLedger> {
    const skill = skillOf(projectPath, scope);
    const before = await answerOf(bridge(projectPath, [skill, 'show', scope]), (raw) =>
      loopLedgerSchema.parse(raw),
    );
    if (loopStatus(before, now).kind === 'running') {
      throw new LoopChangeRefused(
        'This loop is running now. Ask the agent that runs it, or wait for it to stop.',
      );
    }
    const answer = await answerOf(bridge(projectPath, [skill, ...change]), (raw) =>
      z.union([refusedChangeSchema, loopLedgerSchema]).parse(raw),
    );
    if ('refused' in answer) throw new LoopChangeRefused(answer.refused);
    return answer;
  }

  return {
    async markItem(projectPath, scope, itemNumber, state) {
      if (!ITEM_NUMBER_PATTERN.test(itemNumber)) {
        throw new LoopNotFound(`${scope} item ${itemNumber}`);
      }
      return changed(projectPath, scope, ['mark', scope, itemNumber, state], options.now());
    },

    setStatus(projectPath, scope, status) {
      return changed(projectPath, scope, ['status', scope, LEDGER_STATUS[status]], options.now());
    },

    pause(projectPath, scope, question) {
      return changed(projectPath, scope, ['pause', scope, question], options.now());
    },

    resume(projectPath, scope) {
      return changed(projectPath, scope, ['resume', scope], options.now());
    },

    setMode(projectPath, scope, mode) {
      return changed(projectPath, scope, ['mode', scope, mode], options.now());
    },

    async list(projectPath) {
      const skill = skillDirectory(projectPath);
      if (!skill) return { available: false, loops: [], unreadable: [] };
      const signature = `${skill}\u0000${ledgersSignature(projectPath)}`;
      const known = listings.get(projectPath);
      if (known?.signature === signature) return known.response;
      const listing = await answerOf(bridge(projectPath, [skill, 'list']), (raw) =>
        loopListingSchema.parse(raw),
      );
      const response = { available: true, loops: listing.loops, unreadable: listing.unreadable };
      listings.set(projectPath, { signature, response });
      return response;
    },

    async read(projectPath, scope) {
      const skill = skillOf(projectPath, scope);
      return answerOf(bridge(projectPath, [skill, 'show', scope]), (raw) =>
        loopLedgerSchema.parse(raw),
      );
    },
  };
}

async function answerOf<T>(output: Promise<string>, parse: (raw: unknown) => T): Promise<T> {
  try {
    return parse(JSON.parse(await output));
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown failure';
    throw new LoopBridgeFailed(`The loop skill did not answer as expected: ${reason}`, {
      cause: error,
    });
  }
}

function loopsDirectory(projectPath: string): string {
  return join(projectPath, '.claude', 'loops');
}

function ledgersSignature(projectPath: string): string {
  const directory = loopsDirectory(projectPath);
  if (!existsSync(directory)) return '';
  return readdirSync(directory)
    .filter((name) => name.endsWith(LEDGER_SUFFIX))
    .sort()
    .map((name) => {
      const stats = statSync(join(directory, name));
      return `${name}:${String(stats.mtimeMs)}:${String(stats.size)}`;
    })
    .join('|');
}
