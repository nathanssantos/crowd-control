import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { describe, expect, it } from 'vitest';
import { helperBinary, repository } from './integration-rig.ts';

const LIVE_LINE = 'Sessão no ar';
const START_MS = 1000 * 150; // 150 s
const GONE_MS = 1000 * 20; // 20 s

function descendantsOf(root: number): number[] {
  const table = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/u).map(Number) as [number, number]);
  const found: number[] = [];
  const queue = [root];
  while (queue.length > 0) {
    const parent = queue.shift() ?? 0;
    for (const [pid, ppid] of table) {
      if (ppid === parent && !found.includes(pid)) {
        found.push(pid);
        queue.push(pid);
      }
    }
  }
  return found;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function startTool(): Promise<{ tool: ChildProcess; tree: number[] }> {
  const tool = spawn(
    process.execPath,
    [
      '--experimental-transform-types',
      '--no-warnings',
      join('packages', 'assistant-voice-pipeline', 'src', 'live', 'main.ts'),
      '--no-microphone',
      '--window',
      'none',
      '--volume',
      '0',
      '--seconds',
      '600',
      '--helper-binary',
      helperBinary,
    ],
    { cwd: repository, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('the live session did not start'));
    }, START_MS);
    createInterface({ input: tool.stdout as NodeJS.ReadableStream }).on('line', (line) => {
      if (!line.includes(LIVE_LINE)) return;
      clearTimeout(timer);
      resolve();
    });
  });
  return { tool, tree: descendantsOf(tool.pid ?? 0) };
}

async function nothingLeft(pids: number[]): Promise<number[]> {
  const deadline = Date.now() + GONE_MS;
  while (Date.now() < deadline) {
    const left = pids.filter(alive);
    if (left.length === 0) return [];
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return pids.filter(alive);
}

describe('stopping the live session', () => {
  it('Ctrl+C stops the service, the helper, the voice process and the whisper', async () => {
    const { tool, tree } = await startTool();
    expect(tree.length).toBeGreaterThanOrEqual(4);
    const exited = new Promise<number | null>((resolve) => tool.once('exit', resolve));
    tool.kill('SIGINT');
    expect(await exited).toBe(130);
    expect(await nothingLeft(tree)).toEqual([]);
  });

  it('a tool killed outright leaves nothing behind either', async () => {
    const { tool, tree } = await startTool();
    tool.kill('SIGKILL');
    expect(await nothingLeft([...tree, tool.pid ?? 0])).toEqual([]);
  });
});
