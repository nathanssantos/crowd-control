import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { mkdirSync, openSync, rmSync, statSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  type ConnectionState,
  encodeRequest,
  isRunning,
  LineDecoder,
  waitForExit,
} from '@crowd-control/assistant-helper-client';
import type { PipelineLogger, VoiceProcessPort } from './core.ts';
import {
  parseVoiceLine,
  type VoiceProcessCommand,
  type VoiceProcessEvent,
} from './voiceProtocol.ts';

export interface VoiceProcessLaunch {
  uvScript: string;
  dataDirectory: string;
  helperDirectory: string;
  modelsDirectory: string;
  ownerPid?: number;
}

export class VoiceCommandError extends Error {
  override readonly name = 'VoiceCommandError';

  constructor(
    readonly command: string,
    readonly code: string,
    message: string,
  ) {
    super(`${command}: ${code}: ${message}`);
  }
}

const SOCKET_NAME = 'voice.sock';
const START_TIMEOUT_MS = 1000 * 90; // 90 s
const COMMAND_TIMEOUT_MS = 1000 * 15; // 15 s
const QUIT_TIMEOUT_MS = 1000 * 15; // 15 s
const POLL_MS = 50;
const RECONNECT_ATTEMPTS = 40;
const RECONNECT_DELAY_MS = 250;
const CHILD_WATCH_MS = 2_000;
const ORPHAN_PARENT = '1';

interface Pending {
  command: string;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class VoiceProcessClient implements VoiceProcessPort {
  private child: ChildProcess | undefined;
  private socket: Socket | undefined;
  private nextId = 0;
  private closing = false;
  private readonly pending = new Map<string, Pending>();
  private readonly listeners = new Set<(event: VoiceProcessEvent) => void>();
  private readonly connectionListeners = new Set<(state: ConnectionState) => void>();
  private voicePid: number | undefined;
  private children = new Set<number>();
  private childWatch: NodeJS.Timeout | undefined;

  private constructor(
    private readonly launch: VoiceProcessLaunch,
    private readonly logger: PipelineLogger,
  ) {}

  static async start(
    launch: VoiceProcessLaunch,
    logger: PipelineLogger,
  ): Promise<VoiceProcessClient> {
    const client = new VoiceProcessClient(launch, logger);
    await client.spawnProcess();
    await client.connect();
    return client;
  }

  get pid(): number | undefined {
    return this.child?.pid;
  }

  get processChildren(): number[] {
    return [...this.children];
  }

  get socketPath(): string {
    return join(this.launch.dataDirectory, SOCKET_NAME);
  }

  command(name: VoiceProcessCommand, params: Record<string, unknown> = {}): Promise<unknown> {
    const socket = this.socket;
    if (socket === undefined)
      return Promise.reject(new Error(`${name}: the voice process is not connected`));
    this.nextId += 1;
    const id = `v${String(this.nextId)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${name}: no answer in ${String(COMMAND_TIMEOUT_MS)} ms`));
      }, COMMAND_TIMEOUT_MS);
      this.pending.set(id, { command: name, resolve, reject, timer });
      socket.write(encodeRequest(id, name, params));
    });
  }

  listen(listener: (event: VoiceProcessEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onConnectionChange(listener: (state: ConnectionState) => void): () => void {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  async stop(): Promise<void> {
    this.closing = true;
    clearInterval(this.childWatch);
    const pid = this.child?.pid;
    await this.command('voice.quit').catch(() => undefined);
    if (pid !== undefined && !(await waitForExit(pid, QUIT_TIMEOUT_MS)))
      this.child?.kill('SIGTERM');
    this.socket?.destroy();
    this.socket = undefined;
    this.rejectPending(new Error('the voice client was closed'));
  }

  private async spawnProcess(): Promise<void> {
    mkdirSync(this.launch.dataDirectory, { recursive: true, mode: 0o700 });
    rmSync(this.socketPath, { force: true });
    const log = openSync(join(this.launch.dataDirectory, 'voice-process.log'), 'a');
    const child = spawn(
      this.launch.uvScript,
      [
        'run',
        '--frozen',
        'python',
        '-m',
        'assistant_voice.process.main',
        '--data-dir',
        this.launch.dataDirectory,
        '--helper-dir',
        this.launch.helperDirectory,
        '--owner-pid',
        String(this.launch.ownerPid ?? process.pid),
      ],
      {
        env: {
          ...process.env,
          ASSISTANT_VOICE_MODELS: this.launch.modelsDirectory,
          UV_OFFLINE: '1',
        },
        stdio: ['ignore', log, log],
      },
    );
    this.child = child;
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (socketExists(this.socketPath)) return;
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(
          `the voice process exited before opening ${SOCKET_NAME}; see voice-process.log`,
        );
      }
      await delay(POLL_MS);
    }
    throw new Error(
      `the voice process did not open ${SOCKET_NAME} in ${String(START_TIMEOUT_MS)} ms`,
    );
  }

  private async connect(): Promise<void> {
    const socket = await new Promise<Socket>((resolve, reject) => {
      const candidate = createConnection({ path: this.socketPath });
      candidate.once('error', reject);
      candidate.once('connect', () => {
        candidate.off('error', reject);
        resolve(candidate);
      });
    });
    const decoder = new LineDecoder();
    socket.on('data', (chunk: Buffer) => {
      for (const line of decoder.push(chunk)) {
        if (line.kind === 'overflow') continue;
        this.dispatch(line.text);
      }
    });
    socket.on('error', () => undefined);
    socket.on('close', () => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.rejectPending(new Error('the connection to the voice process closed'));
      if (!this.closing) void this.recover();
    });
    this.socket = socket;
    this.watchChildren();
    for (const listener of this.connectionListeners) listener('connected');
  }

  private watchChildren(): void {
    clearInterval(this.childWatch);
    void this.command('voice.hello')
      .then((hello) => {
        const pid = (hello as { pid?: unknown }).pid;
        if (typeof pid !== 'number') return;
        this.voicePid = pid;
        void this.snapshotChildren();
        this.childWatch = setInterval(() => void this.snapshotChildren(), CHILD_WATCH_MS);
        this.childWatch.unref();
      })
      .catch(() => undefined);
  }

  private async snapshotChildren(): Promise<void> {
    const pid = this.voicePid;
    if (pid === undefined || !isRunning(pid)) return;
    const output = await run('pgrep', ['-P', String(pid)]);
    this.children = new Set(output.split('\n').filter(Boolean).map(Number));
  }

  private async reapOrphans(): Promise<void> {
    clearInterval(this.childWatch);
    for (const child of this.children) {
      if (!isRunning(child)) continue;
      const parent = (await run('ps', ['-o', 'ppid=', '-p', String(child)])).trim();
      if (parent === ORPHAN_PARENT) process.kill(child, 'SIGTERM');
    }
    this.children.clear();
  }

  private dispatch(text: string): void {
    const inbound = parseVoiceLine(text);
    if (inbound.kind === 'ignored') return;
    if (inbound.kind === 'event') {
      if (inbound.event.name === 'model.state') void this.snapshotChildren();
      for (const listener of [...this.listeners]) listener(inbound.event);
      return;
    }
    const pending = typeof inbound.id === 'string' ? this.pending.get(inbound.id) : undefined;
    if (pending === undefined || typeof inbound.id !== 'string') return;
    this.pending.delete(inbound.id);
    clearTimeout(pending.timer);
    if (inbound.kind === 'failure') {
      pending.reject(new VoiceCommandError(pending.command, inbound.code, inbound.message));
      return;
    }
    pending.resolve(inbound.result);
  }

  private rejectPending(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  private processAlive(): boolean {
    const child = this.child;
    if (child?.pid === undefined) return false;
    return child.exitCode === null && child.signalCode === null && isRunning(child.pid);
  }

  private isClosing(): boolean {
    return this.closing;
  }

  private async recover(): Promise<void> {
    for (const listener of this.connectionListeners) listener('reconnecting');
    for (let attempt = 0; attempt < RECONNECT_ATTEMPTS && !this.isClosing(); attempt += 1) {
      await delay(RECONNECT_DELAY_MS);
      try {
        if (!this.processAlive()) {
          await this.reapOrphans();
          await this.spawnProcess();
        }
        await this.connect();
        return;
      } catch (error) {
        this.logger.warn(
          `voice process recovery ${String(attempt + 1)} failed: ${(error as Error).message}`,
        );
      }
    }
    if (!this.isClosing())
      for (const listener of this.connectionListeners) listener('disconnected');
  }
}

function socketExists(path: string): boolean {
  try {
    return statSync(path).isSocket();
  } catch {
    return false;
  }
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, (_error, stdout) => {
      resolve(stdout);
    });
  });
}
