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

export interface LoopAt {
  projectPath: string;
  scope: string;
}

export interface LoopItemChange {
  itemNumber: string;
  state: LoopItemState;
}

export interface LoopReader {
  list: (projectPath: string) => Promise<LoopsResponse>;
  read: (loop: LoopAt) => Promise<LoopLedger>;
  markItem: (loop: LoopAt, change: LoopItemChange) => Promise<LoopLedger>;
  setStatus: (loop: LoopAt, status: LoopClosing) => Promise<LoopLedger>;
  pause: (loop: LoopAt, question: string) => Promise<LoopLedger>;
  resume: (loop: LoopAt) => Promise<LoopLedger>;
  setMode: (loop: LoopAt, mode: string) => Promise<LoopLedger>;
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

type Bridge = (projectPath: string, argumentsList: string[]) => Promise<string>;

interface LoopBridge {
  options: LoopReaderOptions;
  bridge: Bridge;
  skillDirectory: (projectPath: string) => string | null;
}

function skillOf({ skillDirectory }: LoopBridge, { projectPath, scope }: LoopAt): string {
  if (!SCOPE_PATTERN.test(scope)) throw new LoopNotFound(scope);
  const skill = skillDirectory(projectPath);
  if (!skill) throw new LoopSkillMissing(projectPath);
  if (!existsSync(join(loopsDirectory(projectPath), scope + LEDGER_SUFFIX))) {
    throw new LoopNotFound(scope);
  }
  return skill;
}

async function readLedger(loopBridge: LoopBridge, loop: LoopAt): Promise<LoopLedger> {
  const skill = skillOf(loopBridge, loop);
  return answerOf(loopBridge.bridge(loop.projectPath, [skill, 'show', loop.scope]), (raw) =>
    loopLedgerSchema.parse(raw),
  );
}

async function changed(
  loopBridge: LoopBridge,
  { loop, change }: { loop: LoopAt; change: string[] },
): Promise<LoopLedger> {
  const now = loopBridge.options.now();
  const skill = skillOf(loopBridge, loop);
  const before = await answerOf(
    loopBridge.bridge(loop.projectPath, [skill, 'show', loop.scope]),
    (raw) => loopLedgerSchema.parse(raw),
  );
  if (loopStatus(before, now).kind === 'running') {
    throw new LoopChangeRefused(
      'This loop is running now. Ask the agent that runs it, or wait for it to stop.',
    );
  }
  const answer = await answerOf(loopBridge.bridge(loop.projectPath, [skill, ...change]), (raw) =>
    z.union([refusedChangeSchema, loopLedgerSchema]).parse(raw),
  );
  if ('refused' in answer) throw new LoopChangeRefused(answer.refused);
  return answer;
}

function createListing(loopBridge: LoopBridge): LoopReader['list'] {
  const listings = new Map<string, { signature: string; response: LoopsResponse }>();
  return async (projectPath) => {
    const skill = loopBridge.skillDirectory(projectPath);
    if (!skill) return { available: false, loops: [], unreadable: [] };
    const signature = `${skill}\u0000${ledgersSignature(projectPath)}`;
    const known = listings.get(projectPath);
    if (known?.signature === signature) return known.response;
    const listing = await answerOf(loopBridge.bridge(projectPath, [skill, 'list']), (raw) =>
      loopListingSchema.parse(raw),
    );
    const response = { available: true, loops: listing.loops, unreadable: listing.unreadable };
    listings.set(projectPath, { signature, response });
    return response;
  };
}

export function createLoopReader(options: LoopReaderOptions): LoopReader {
  const run = options.run ?? pythonRunner(options.python);
  const loopBridge: LoopBridge = {
    options,
    bridge: (projectPath, argumentsList) =>
      run(['-I', options.bridgeScript, ...argumentsList], {
        cwd: projectPath,
        timeoutMs: BRIDGE_TIMEOUT_MS,
      }),
    skillDirectory: (projectPath) =>
      skillDirectoryWith(options, { projectPath, skill: LOOP_SKILL, file: LEDGER_SCRIPT }),
  };

  return {
    async markItem(loop, { itemNumber, state }) {
      if (!ITEM_NUMBER_PATTERN.test(itemNumber)) {
        throw new LoopNotFound(`${loop.scope} item ${itemNumber}`);
      }
      return changed(loopBridge, { loop, change: ['mark', loop.scope, itemNumber, state] });
    },
    setStatus: (loop, status) =>
      changed(loopBridge, { loop, change: ['status', loop.scope, LEDGER_STATUS[status]] }),
    pause: (loop, question) =>
      changed(loopBridge, { loop, change: ['pause', loop.scope, question] }),
    resume: (loop) => changed(loopBridge, { loop, change: ['resume', loop.scope] }),
    setMode: (loop, mode) => changed(loopBridge, { loop, change: ['mode', loop.scope, mode] }),
    list: createListing(loopBridge),
    read: (loop) => readLedger(loopBridge, loop),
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
