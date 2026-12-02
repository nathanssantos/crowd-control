import type {
  CommandName,
  ConnectionState,
  EventData,
  EventName,
} from '@crowd-control/assistant-helper-client';
import type { RuntimeClock, VoiceEvent } from '@crowd-control/assistant-runtime';
import type { HelperPort, VoiceProcessPort } from './core.ts';
import type { VoiceProcessCommand, VoiceProcessEvent } from './voiceProtocol.ts';

export interface SentCommand {
  name: string;
  params: Record<string, unknown> | undefined;
}

export class FakeHelper implements HelperPort {
  readonly sent: SentCommand[] = [];
  readonly failures = new Map<string, { code: string; message: string }>();
  playbackSampleRates = [16_000, 24_000];
  microphonePermission = 'granted';
  readonly results = new Map<string, unknown>();
  readonly delays = new Map<string, Promise<void>>();
  private readonly listeners = new Map<string, Set<(data: unknown, uptimeNs: number) => void>>();
  private readonly connection = new Set<(state: ConnectionState) => void>();

  command(name: CommandName, params?: object): Promise<never> {
    this.sent.push({ name, params: params as Record<string, unknown> | undefined });
    const failure = this.failures.get(name);
    if (failure !== undefined)
      return Promise.reject(Object.assign(new Error(failure.message), { code: failure.code }));
    const result = this.results.has(name) ? this.results.get(name) : this.defaultResult(name);
    const delay = this.delays.get(name);
    if (delay !== undefined) return delay.then(() => result as never);
    return Promise.resolve(result as never);
  }

  private defaultResult(name: CommandName): object {
    if (name === 'helper.hello') return { playbackSampleRates: this.playbackSampleRates };
    if (name === 'permissions.status') return { microphone: this.microphonePermission };
    if (name === 'audio.devices' || name === 'audio.setPreferredDevices') {
      return {
        input: null,
        output: null,
        inputs: [],
        outputs: [],
        preferredInput: null,
        preferredOutput: null,
      };
    }
    return {};
  }

  on<E extends EventName>(
    name: E,
    listener: (data: EventData<E>, uptimeNs: number) => void,
  ): () => void {
    const set = this.listeners.get(name) ?? new Set();
    set.add(listener as (data: unknown, uptimeNs: number) => void);
    this.listeners.set(name, set);
    return () => set.delete(listener as (data: unknown, uptimeNs: number) => void);
  }

  onConnectionChange(listener: (state: ConnectionState) => void): () => void {
    this.connection.add(listener);
    return () => this.connection.delete(listener);
  }

  emit<E extends EventName>(name: E, data: EventData<E>): void {
    for (const listener of this.listeners.get(name) ?? []) listener(data, 1);
  }

  connectionChanged(state: ConnectionState): void {
    for (const listener of this.connection) listener(state);
  }

  names(): string[] {
    return this.sent.map((each) => each.name);
  }

  last(name: string): Record<string, unknown> | undefined {
    return this.sent.filter((each) => each.name === name).at(-1)?.params;
  }

  listenerCount(): number {
    return (
      [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0) + this.connection.size
    );
  }
}

export class FakeVoice implements VoiceProcessPort {
  readonly sent: SentCommand[] = [];
  readonly failures = new Set<string>();
  readonly results = new Map<string, unknown>();
  readonly errors = new Map<string, Error>();
  captureConnected = true;
  stopped: string[] = [];
  private readonly listeners = new Set<(event: VoiceProcessEvent) => void>();
  private readonly connection = new Set<(state: ConnectionState) => void>();

  command(name: VoiceProcessCommand, params?: Record<string, unknown>): Promise<unknown> {
    this.sent.push({ name, params });
    if (this.failures.has(name)) return Promise.reject(new Error(`${name} failed`));
    const error = this.errors.get(name);
    if (error !== undefined) return Promise.reject(error);
    if (this.results.has(name)) return Promise.resolve(this.results.get(name));
    if (name === 'voice.hello') {
      return Promise.resolve({
        protocolVersion: 1,
        models: {},
        captureConnected: this.captureConnected,
      });
    }
    if (name === 'speak.stop') return Promise.resolve({ stopped: this.stopped });
    return Promise.resolve({});
  }

  listen(listener: (event: VoiceProcessEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onConnectionChange(listener: (state: ConnectionState) => void): () => void {
    this.connection.add(listener);
    return () => this.connection.delete(listener);
  }

  emit(event: VoiceProcessEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  connectionChanged(state: ConnectionState): void {
    for (const listener of this.connection) listener(state);
  }

  names(): string[] {
    return this.sent.map((each) => each.name);
  }

  last(name: string): Record<string, unknown> | undefined {
    return this.sent.filter((each) => each.name === name).at(-1)?.params;
  }
}

export class ManualClock implements RuntimeClock {
  private time = Date.UTC(2026, 10, 28, 12);
  private readonly timers = new Set<{ at: number; task: () => void }>();

  now = (): Date => new Date(this.time);

  after = (delayMs: number, task: () => void): (() => void) => {
    const timer = { at: this.time + delayMs, task };
    this.timers.add(timer);
    return () => {
      this.timers.delete(timer);
    };
  };

  advance(ms: number): void {
    this.time += ms;
    for (const timer of [...this.timers].sort((left, right) => left.at - right.at)) {
      if (timer.at > this.time || !this.timers.has(timer)) continue;
      this.timers.delete(timer);
      timer.task();
    }
  }
}

export function collect(
  listen: (listener: (event: VoiceEvent) => void) => () => void,
): VoiceEvent[] {
  const events: VoiceEvent[] = [];
  listen((event) => events.push(event));
  return events;
}

export async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) await Promise.resolve();
}
