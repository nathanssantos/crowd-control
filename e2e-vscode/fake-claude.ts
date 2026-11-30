import { execFile } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DATA_FOLDER } from '@crowd-control/protocol';
import { FAKE_MODEL, fakeAnswerTo, SLOW_WORD } from './fake-claude-answers.ts';
import { type SimulatedSession, sendStep, targetOf } from './session-simulator.ts';

export interface FakeClaudeRecord {
  event: 'started' | 'typed' | 'input' | 'stopped' | 'prompted' | 'answered' | 'interrupted';
  pid: number;
  sessionId: string;
  argv?: string[];
  configDirectory?: string | null;
  claudeVariables?: string[];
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
const settingsAt = argv.indexOf('--settings');
const settingsFile = settingsAt >= 0 ? argv[settingsAt + 1] : undefined;
const THINKING_MS = 800;
const SLOW_THINKING_MS = 1000 * 20; // 20 s

interface HookSettings {
  hooks?: Record<string, { hooks?: { command?: string }[] }[]>;
}

function hookCommand(event: string): string | null {
  if (settingsFile === undefined) return null;
  const settings = JSON.parse(readFileSync(settingsFile, 'utf8')) as HookSettings;
  return settings.hooks?.[event]?.[0]?.hooks?.[0]?.command ?? null;
}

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
  await fireHook('SessionEnd');
  await sendStep(target, session, 'end').catch(() => undefined);
  process.exit(0);
}

process.on('SIGINT', () => void stop('SIGINT'));
process.on('SIGTERM', () => void stop('SIGTERM'));

const transcript = join(
  dirname(log ?? join(home, 'fake-claude.jsonl')),
  'transcripts',
  `${sessionId}.jsonl`,
);

function fireHook(event: string, extra: Record<string, unknown> = {}): Promise<void> {
  const command = hookCommand(event);
  if (command === null) return Promise.resolve();
  const payload = JSON.stringify({
    hook_event_name: event,
    session_id: sessionId,
    transcript_path: transcript,
    cwd: process.cwd(),
    permission_mode: 'default',
    ...extra,
  });
  return new Promise((resolve) => {
    const child = execFile('/bin/sh', ['-c', command], () => {
      resolve();
    });
    child.stdin?.end(payload);
  });
}

let thinking: NodeJS.Timeout | null = null;
const ANSWERS_VARIABLE = 'FAKE_CLAUDE_ANSWERS';
const answersThroughObservation =
  settingsFile === undefined && process.env[ANSWERS_VARIABLE] === '1';

function submitted(prompt: string): Promise<void> {
  return settingsFile === undefined
    ? sendStep(target, { ...session, prompt, transcriptPath: transcript }, 'work').catch(
        () => undefined,
      )
    : fireHook('UserPromptSubmit', { prompt });
}

function finished(): Promise<void> {
  return settingsFile === undefined
    ? sendStep(target, { ...session, transcriptPath: transcript }, 'finish').catch(() => undefined)
    : fireHook('Stop');
}

async function answer(prompt: string): Promise<void> {
  if (settingsFile === undefined && !answersThroughObservation) return;
  await submitted(prompt);
  record({ event: 'prompted', text: prompt });
  const delay = prompt.includes(SLOW_WORD) ? SLOW_THINKING_MS : THINKING_MS;
  thinking = setTimeout(() => {
    thinking = null;
    mkdirSync(dirname(transcript), { recursive: true });
    const text = fakeAnswerTo(prompt);
    appendFileSync(
      transcript,
      `${JSON.stringify({
        type: 'assistant',
        uuid: `answer-${String(Date.now())}`,
        isSidechain: false,
        message: {
          role: 'assistant',
          model: FAKE_MODEL,
          stop_reason: 'end_turn',
          content: [{ type: 'text', text }],
        },
      })}\n`,
    );
    record({ event: 'answered', text });
    void finished();
  }, delay);
}

function interrupt(): void {
  if (thinking === null) return;
  clearTimeout(thinking);
  thinking = null;
  record({ event: 'interrupted' });
  void finished();
}

const claudeVariables = Object.keys(process.env).filter((name) => name.startsWith('CLAUDE'));
record({ event: 'started', argv, configDirectory, claudeVariables, directory: process.cwd() });
await sendStep(target, session, 'start');
process.stdout.write(`fake claude ${sessionId} > `);
const ENTER = '\r';
const NEW_LINE = '\n';
const INTERRUPT = '\u0003';
const ESCAPE = '\u001b';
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
      if (character === ESCAPE) {
        interrupt();
      } else if (character === ENTER || character === NEW_LINE) {
        record({ event: 'input', text: line });
        void answer(line);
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
