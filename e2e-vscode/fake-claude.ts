import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { DATA_FOLDER } from '@crowd-control/protocol';
import { type SimulatedSession, sendStep, targetOf } from './session-simulator.ts';

export interface FakeClaudeRecord {
  event: 'started' | 'input' | 'stopped';
  pid: number;
  sessionId: string;
  argv?: string[];
  configDirectory?: string | null;
  text?: string;
  signal?: string;
}

const LOG_VARIABLE = 'FAKE_CLAUDE_LOG';
const log = process.env[LOG_VARIABLE];
const home = process.env.CROWD_CONTROL_HOME ?? DATA_FOLDER;
const argv = process.argv.slice(2);
const subcommand = argv[0] !== undefined && !argv[0].startsWith('-');
if (subcommand) process.exit(0);
const resumeAt = argv.indexOf('--resume');
const sessionId = (resumeAt >= 0 ? argv[resumeAt + 1] : undefined) ?? `fake-${String(process.pid)}`;
const configDirectory = process.env.CLAUDE_CONFIG_DIR ?? null;

function record(entry: Omit<FakeClaudeRecord, 'pid' | 'sessionId'>): void {
  if (log === undefined) return;
  appendFileSync(log, `${JSON.stringify({ ...entry, pid: process.pid, sessionId })}\n`);
}

const target = targetOf(home);
const session: SimulatedSession = {
  sessionId,
  cwd: process.cwd(),
  pid: process.pid,
  ...(process.env.TERM_PROGRAM === undefined ? {} : { termProgram: process.env.TERM_PROGRAM }),
  ...(configDirectory === null ? {} : { configDirectory }),
};

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  record({ event: 'stopped', signal });
  await sendStep(target, session, 'end').catch(() => undefined);
  process.exit(0);
}

process.on('SIGINT', () => void stop('SIGINT'));
process.on('SIGTERM', () => void stop('SIGTERM'));

record({ event: 'started', argv, configDirectory });
await sendStep(target, session, 'start');
process.stdout.write(`fake claude ${sessionId} > `);
createInterface({ input: process.stdin, terminal: false }).on('line', (text) => {
  record({ event: 'input', text });
});
