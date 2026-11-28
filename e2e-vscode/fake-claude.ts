import { appendFileSync } from 'node:fs';
import { DATA_FOLDER } from '@crowd-control/protocol';
import { type SimulatedSession, sendStep, targetOf } from './session-simulator.ts';

export interface FakeClaudeRecord {
  event: 'started' | 'typed' | 'input' | 'stopped';
  pid: number;
  sessionId: string;
  argv?: string[];
  configDirectory?: string | null;
  directory?: string;
  text?: string;
  signal?: string;
}

const LOG_VARIABLE = 'FAKE_CLAUDE_LOG';
const log = process.env[LOG_VARIABLE];
const home = process.env.CROWD_CONTROL_HOME ?? DATA_FOLDER;
const argv = process.argv.slice(2);
const SUBCOMMANDS: ReadonlySet<string> = new Set(['mcp', 'config', 'doctor', 'update', 'install']);
if (argv[0] !== undefined && SUBCOMMANDS.has(argv[0])) process.exit(0);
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

record({ event: 'started', argv, configDirectory, directory: process.cwd() });
await sendStep(target, session, 'start');
process.stdout.write(`fake claude ${sessionId} > `);
const ENTER = '\r';
const NEW_LINE = '\n';
const INTERRUPT = '\u0003';
const ERASE = '\u007f';
const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';

function readKeystrokes(): void {
  let line = '';
  let previous = '';
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (received: string) => {
    const chunk = received.replaceAll(PASTE_START, '').replaceAll(PASTE_END, '');
    for (const character of chunk) {
      const afterEnter = character === NEW_LINE && previous === ENTER;
      previous = character;
      if (afterEnter) continue;
      if (character === ENTER || character === NEW_LINE) {
        record({ event: 'input', text: line });
        line = '';
        process.stdout.write('\r\n');
      } else if (character === INTERRUPT) {
        void stop('SIGINT');
        return;
      } else if (character === ERASE) {
        line = line.slice(0, -1);
        process.stdout.write('\b \b');
      } else {
        line += character;
        process.stdout.write(character);
      }
    }
    if (line !== '') record({ event: 'typed', text: line });
  });
}

readKeystrokes();
