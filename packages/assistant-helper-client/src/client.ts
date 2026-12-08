import { createConnection, type Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { encodeRequest, LineDecoder } from './framing.ts';
import { parseInbound, parseResult, type TypedEvent } from './inbound.ts';
import {
  type HelperLaunch,
  isRunning,
  type LaunchedHelper,
  launchHelper,
  socketPaths,
  waitForExit,
} from './launcher.ts';
import { type PlaybackHeaderOptions, playbackHeaderLine } from './playbackHeader.ts';
import {
  type CommandName,
  type CommandParams,
  type CommandResult,
  type EventData,
  type EventName,
  type HelperFailure,
  commandSchemas,
} from './schemas.ts';

export interface HelperLogger {
  warn(message: string): void;
}

export type ConnectionState = 'connected' | 'reconnecting' | 'disconnected';

export interface AssistantHelperOptions {
  commandTimeoutMs?: number;
  reconnectAttempts?: number;
  reconnectDelayMs?: number;
  logger?: HelperLogger;
}

export class HelperCommandError extends Error {
  override readonly name = 'HelperCommandError';
  readonly code: HelperFailure['code'];
  readonly permission: HelperFailure['permission'];

  constructor(
    readonly command: string,
    failure: HelperFailure,
  ) {
    super(`${command}: ${failure.code}: ${failure.message}`);
    this.code = failure.code;
    this.permission = failure.permission;
  }
}

export class HelperConnectionError extends Error {
  override readonly name = 'HelperConnectionError';
}

export class HelperProtocolError extends Error {
  override readonly name = 'HelperProtocolError';
}

interface PendingCommand {
  command: CommandName;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

type EventListener = (data: never, uptimeNs: number) => void;

const DEFAULT_COMMAND_TIMEOUT_MS = 5_000;
const AUDIO_ENGINE_TIMEOUT_MS = 1000 * 20; // 20 s
const SLOW_COMMANDS: ReadonlySet<CommandName> = new Set([
  'capture.start',
  'capture.stop',
  'capture.setVoiceProcessing',
]);

export function commandTimeout(name: CommandName, defaultMs: number): number {
  return SLOW_COMMANDS.has(name) ? Math.max(defaultMs, AUDIO_ENGINE_TIMEOUT_MS) : defaultMs;
}
const DEFAULT_RECONNECT_ATTEMPTS = 20;
const DEFAULT_RECONNECT_DELAY_MS = 250;
const LONGEST_RECONNECT_DELAY_MS = 1000 * 5; // 5 s
const FIRST_CONNECTION_WINDOW_MS = 1000 * 10; // 10 s

export function reconnectDelay(firstDelayMs: number, attempt: number): number {
  return Math.min(LONGEST_RECONNECT_DELAY_MS, firstDelayMs * 2 ** attempt);
}
const QUIT_TIMEOUT_MS = 3_000;

export interface PlaybackStream {
  write(pcm: Buffer): Promise<void>;
  end(): Promise<void>;
  readonly socket: Socket;
}

export class AssistantHelper {
  private control: Socket | undefined;
  private nextId = 0;
  private readonly pending = new Map<string, PendingCommand>();
  private readonly listeners = new Map<EventName, Set<EventListener>>();
  private readonly connectionListeners = new Set<(state: ConnectionState) => void>();
  private closing = false;
  private readonly commandTimeoutMs: number;
  private readonly reconnectAttempts: number;
  private readonly reconnectDelayMs: number;
  private readonly logger: HelperLogger;

  private helper: LaunchedHelper;
  private readonly launch: HelperLaunch | undefined;

  private constructor(
    { helper, launch }: { helper: LaunchedHelper; launch: HelperLaunch | undefined },
    options: AssistantHelperOptions,
  ) {
    this.helper = helper;
    this.launch = launch;
    this.commandTimeoutMs = options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
    this.reconnectAttempts = options.reconnectAttempts ?? DEFAULT_RECONNECT_ATTEMPTS;
    this.reconnectDelayMs = options.reconnectDelayMs ?? DEFAULT_RECONNECT_DELAY_MS;
    this.logger = options.logger ?? console;
  }

  static async start(
    launch: HelperLaunch,
    options: AssistantHelperOptions = {},
  ): Promise<AssistantHelper> {
    const client = new AssistantHelper({ helper: await launchHelper(launch), launch }, options);
    await client.openControlOnceListening();
    return client;
  }

  static async attach(
    { dataDirectory, pid }: { dataDirectory: string; pid: number },
    options: AssistantHelperOptions = {},
  ): Promise<AssistantHelper> {
    const client = new AssistantHelper(
      { helper: { pid, dataDirectory, child: undefined }, launch: undefined },
      options,
    );
    await client.openControl();
    return client;
  }

  get pid(): number {
    return this.helper.pid;
  }

  get dataDirectory(): string {
    return this.helper.dataDirectory;
  }

  get sockets(): ReturnType<typeof socketPaths> {
    return socketPaths(this.helper.dataDirectory);
  }

  command<C extends CommandName>(name: C, params?: CommandParams<C>): Promise<CommandResult<C>> {
    const control = this.control;
    if (control === undefined) {
      return Promise.reject(new HelperConnectionError(`${name}: not connected to the helper`));
    }
    const checked = commandSchemas[name].params.safeParse(params ?? {});
    if (!checked.success) {
      return Promise.reject(new HelperProtocolError(`${name}: ${checked.error.message}`));
    }
    this.nextId += 1;
    const id = `c${this.nextId}`;
    const timeoutMs = commandTimeout(name, this.commandTimeoutMs);
    return new Promise<CommandResult<C>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new HelperConnectionError(`${name}: no answer in ${String(timeoutMs)} ms`));
      }, timeoutMs);
      this.pending.set(id, {
        command: name,
        resolve: (result) => {
          resolve(result as CommandResult<C>);
        },
        reject,
        timer,
      });
      control.write(encodeRequest({ id, command: name, params: checked.data }));
    });
  }

  on<E extends EventName>(
    name: E,
    listener: (data: EventData<E>, uptimeNs: number) => void,
  ): () => void {
    const set = this.listeners.get(name) ?? new Set<EventListener>();
    set.add(listener);
    this.listeners.set(name, set);
    return () => set.delete(listener);
  }

  onConnectionChange(listener: (state: ConnectionState) => void): () => void {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  openCapture(): Socket {
    return createConnection({ path: this.sockets.capture });
  }

  async openPlayback(header?: PlaybackHeaderOptions): Promise<PlaybackStream> {
    const socket = await connect(this.sockets.playback);
    if (header !== undefined) await write(socket, playbackHeaderLine(header));
    return {
      socket,
      write: (pcm) => write(socket, pcm),
      end: () =>
        new Promise<void>((resolve) => {
          socket.end(resolve);
        }),
    };
  }

  async stop(): Promise<void> {
    this.closing = true;
    try {
      await this.command('helper.quit');
    } catch (error) {
      this.logger.warn(`helper.quit did not answer: ${(error as Error).message}`);
    }
    const exited = await waitForExit(this.helper.pid, QUIT_TIMEOUT_MS);
    if (!exited && this.helper.child !== undefined) this.helper.child.kill('SIGTERM');
    this.close();
  }

  close(): void {
    this.closing = true;
    this.control?.destroy();
    this.control = undefined;
    this.rejectPending(new HelperConnectionError('the client was closed'));
  }

  private async openControlOnceListening(): Promise<void> {
    const deadline = Date.now() + FIRST_CONNECTION_WINDOW_MS;
    for (let attempt = 0; ; attempt += 1) {
      try {
        await this.openControl();
        return;
      } catch (error) {
        if (Date.now() >= deadline) throw error;
        await delay(reconnectDelay(this.reconnectDelayMs, attempt));
      }
    }
  }

  private async openControl(): Promise<void> {
    const control = await connect(this.sockets.control);
    const decoder = new LineDecoder();
    control.on('data', (chunk: Buffer) => {
      for (const line of decoder.push(chunk)) {
        if (line.kind === 'overflow') {
          this.logger.warn('the helper sent a line longer than 1 MiB');
          continue;
        }
        this.dispatch(line.text);
      }
    });
    control.on('error', () => undefined);
    control.on('close', () => {
      if (this.control !== control) return;
      this.control = undefined;
      this.rejectPending(new HelperConnectionError('the connection to the helper closed'));
      if (!this.closing) void this.reconnect();
    });
    this.control = control;
    this.emitConnection('connected');
  }

  private dispatch(text: string): void {
    const inbound = parseInbound(text);
    switch (inbound.kind) {
      case 'ignored':
        this.logger.warn(`helper line ignored: ${inbound.reason}`);
        return;
      case 'event':
        this.emitEvent(inbound.event);
        return;
      case 'success':
      case 'failure': {
        const pending = typeof inbound.id === 'string' ? this.pending.get(inbound.id) : undefined;
        if (pending === undefined || typeof inbound.id !== 'string') {
          this.logger.warn(`helper answer without a waiting command: ${String(inbound.id)}`);
          return;
        }
        this.pending.delete(inbound.id);
        clearTimeout(pending.timer);
        if (inbound.kind === 'failure') {
          pending.reject(new HelperCommandError(pending.command, inbound.failure));
          return;
        }
        const result = parseResult(pending.command, inbound.result);
        if (result === undefined) {
          pending.reject(
            new HelperProtocolError(`${pending.command}: the result does not match the protocol`),
          );
          return;
        }
        pending.resolve(result);
      }
    }
  }

  private emitEvent(event: TypedEvent): void {
    for (const listener of this.listeners.get(event.name) ?? []) {
      (listener as (data: unknown, uptimeNs: number) => void)(event.data, event.uptimeNs);
    }
  }

  private emitConnection(state: ConnectionState): void {
    for (const listener of this.connectionListeners) listener(state);
  }

  private rejectPending(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  private async reconnect(): Promise<void> {
    this.emitConnection('reconnecting');
    for (let attempt = 0; attempt < this.reconnectAttempts && !this.isClosing(); attempt += 1) {
      await delay(reconnectDelay(this.reconnectDelayMs, attempt));
      if (this.isClosing()) return;
      try {
        if (!isRunning(this.helper.pid) && this.launch !== undefined) {
          this.helper = await launchHelper(this.launch);
        }
        await this.openControl();
        return;
      } catch (error) {
        this.logger.warn(`reconnect attempt ${attempt + 1} failed: ${(error as Error).message}`);
      }
    }
    if (!this.isClosing()) this.emitConnection('disconnected');
  }

  private isClosing(): boolean {
    return this.closing;
  }
}

function connect(path: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ path });
    const fail = (error: Error): void => {
      socket.destroy();
      reject(new HelperConnectionError(`cannot connect to ${path}: ${error.message}`));
    };
    socket.once('error', fail);
    socket.once('connect', () => {
      socket.off('error', fail);
      resolve(socket);
    });
  });
}

function write(socket: Socket, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.write(data, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
