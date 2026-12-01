import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AssistantRuntime,
  type Brain,
  createAssistantRuntime,
  type RuntimeClock,
  type VoiceEvent,
} from '@crowd-control/assistant-runtime';
import { type AssistantStatus, DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import type { Hotkey, PipelineSettings } from './core.ts';
import { type RunningVoicePipeline, startVoicePipeline } from './factory.ts';
import { voiceHelloSchema } from './voiceProtocol.ts';

export const repository = fileURLToPath(new URL('../../../', import.meta.url));
export const helperBinary =
  process.env.CROWD_CONTROL_HELPER_BINARY ??
  join(repository, 'native/helper/.build/debug/crowd-control-helper');
const modelsDirectory =
  process.env.ASSISTANT_VOICE_MODELS ?? join(repository, '.local/assistant-models');

const AUDIBLE_WAIT_MS = 10_000;
const FOLLOW_UP_WAIT_MS = 5_000;
export const TEST_NAME = 'Vega';
const TEST_HOTKEY: Hotkey = {
  key: 'F19',
  modifiers: ['control', 'option', 'command', 'shift'],
};
export const TEST_SETTINGS: PipelineSettings = {
  name: TEST_NAME,
  wakePhrases: ['ei {nome}', 'ô {nome}'],
  voice: 'pm_alex',
  glossary: ['loja', 'crowd control'],
};

const SAMPLE_RATE = 16_000;
const SAY_VOICE = 'Eddy (Português (Brasil))';
const TRIM_THRESHOLD = 300;
const MODELS_READY_MS = 1000 * 120; // 2 min

export const realClock: RuntimeClock = {
  now: () => new Date(),
  after: (delayMs, task) => {
    const timer = setTimeout(task, delayMs);
    return () => {
      clearTimeout(timer);
    };
  },
};

export function uptimeNs(): number {
  return Number(process.hrtime.bigint());
}

export interface SpokenWav {
  path: string;
  speechEndSeconds: number;
  speechStartSeconds: number;
  durationSeconds: number;
}

function pcmOfWav(path: string): Int16Array {
  const bytes = readFileSync(path);
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    if (id === 'data') {
      const data = bytes.subarray(offset + 8, offset + 8 + size);
      return new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error(`no data chunk in ${path}`);
}

function trimmed(samples: Int16Array): Int16Array {
  let first = 0;
  while (first < samples.length && Math.abs(samples[first] ?? 0) <= TRIM_THRESHOLD) first += 1;
  let last = samples.length - 1;
  while (last > first && Math.abs(samples[last] ?? 0) <= TRIM_THRESHOLD) last -= 1;
  return samples.subarray(first, last + 1);
}

function roomNoise(frames: number): Int16Array {
  return Int16Array.from({ length: frames }, (_, index) => (index % 3) - 1);
}

export interface ClippedSpeech {
  say: string;
  seconds: number;
}

export function spokenWav(
  directory: string,
  name: string,
  parts: (string | number | ClippedSpeech)[],
): SpokenWav {
  const pieces: Int16Array[] = [];
  let speechStartSeconds = -1;
  let speechEndSeconds = 0;
  let position = 0;
  parts.forEach((part, index) => {
    if (typeof part === 'number') {
      pieces.push(roomNoise(Math.round(part * SAMPLE_RATE)));
      position += part;
      return;
    }
    const text = typeof part === 'string' ? part : part.say;
    const clip = join(directory, `${name}-${String(index)}.wav`);
    execFileSync('say', [
      '-v',
      SAY_VOICE,
      '--file-format=WAVE',
      `--data-format=LEI16@${String(SAMPLE_RATE)}`,
      '-o',
      clip,
      text,
    ]);
    const whole = trimmed(pcmOfWav(clip));
    const speech =
      typeof part === 'string' ? whole : whole.subarray(0, Math.round(part.seconds * SAMPLE_RATE));
    if (speechStartSeconds < 0) speechStartSeconds = position;
    pieces.push(speech);
    position += speech.length / SAMPLE_RATE;
    speechEndSeconds = position;
  });
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const pcm = Buffer.alloc(total * 2);
  let at = 0;
  for (const piece of pieces) {
    for (const sample of piece) {
      pcm.writeInt16LE(sample, at);
      at += 2;
    }
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  const path = join(directory, `${name}.wav`);
  writeFileSync(path, Buffer.concat([header, pcm]));
  return { path, speechStartSeconds, speechEndSeconds, durationSeconds: position };
}

export interface Received {
  event: VoiceEvent;
  uptimeNs: number;
}

export class Rig {
  readonly root = mkdtempSync('/tmp/ccp-');
  readonly received: Received[] = [];
  running!: RunningVoicePipeline;
  private clockOffsetNs = Number.POSITIVE_INFINITY;

  constructor(private readonly settings: () => PipelineSettings = () => TEST_SETTINGS) {}

  helperNow(): number {
    return uptimeNs() - this.clockOffsetNs;
  }

  toHelperClock(hrtimeNs: number): number {
    return hrtimeNs - this.clockOffsetNs;
  }

  async followUpOpen(): Promise<void> {
    const { pipeline } = this.running;
    await waitFor(
      () => {
        const { pushToTalk, capturing } = pipeline.diagnostics();
        return pushToTalk === 'tap' && capturing;
      },
      FOLLOW_UP_WAIT_MS,
      'the follow-up window to open',
    );
  }

  async audibleFor(audibleFromUptimeNs: number, milliseconds: number): Promise<void> {
    const until = audibleFromUptimeNs + milliseconds * 1e6;
    await waitFor(() => this.helperNow() >= until, AUDIBLE_WAIT_MS, 'the speech to be audible');
  }

  private calibrate(eventUptimeNs: number): void {
    this.clockOffsetNs = Math.min(this.clockOffsetNs, uptimeNs() - eventUptimeNs);
  }

  async start(): Promise<void> {
    if (!existsSync(join(modelsDirectory, 'manifest.json'))) {
      throw new Error(`no models in ${modelsDirectory}: set ASSISTANT_VOICE_MODELS`);
    }
    const start = await startVoicePipeline({
      repository,
      dataDirectory: join(this.root, 'd'),
      modelsDirectory,
      settings: this.settings,
      clock: realClock,
      hotkey: TEST_HOTKEY,
      helper: { mode: 'test', binary: helperBinary, captureFile: this.silence(1).path },
      logger: { warn: () => undefined },
    });
    if (!start.available) throw new Error(`${start.reason}: ${start.detail}`);
    this.running = start;
    start.pipeline.listen((event) => {
      this.received.push({ event, uptimeNs: uptimeNs() });
    });
    for (const name of [
      'levels',
      'capture.started',
      'capture.clock',
      'play.started',
      'window.changed',
    ] as const) {
      start.helper.on(name, (_data, eventUptimeNs) => {
        this.calibrate(eventUptimeNs);
      });
    }
    await this.modelsReady();
  }

  async modelsReady(): Promise<void> {
    const deadline = Date.now() + MODELS_READY_MS;
    while (Date.now() < deadline) {
      const hello = voiceHelloSchema.safeParse(
        await this.running.voice.command('voice.hello').catch(() => null),
      );
      if (
        hello.success &&
        hello.data.models.whisperSmall === 'ready' &&
        hello.data.models.kokoro === 'ready'
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error('the voice models did not get ready');
  }

  silence(seconds: number): SpokenWav {
    return spokenWav(this.root, `silence-${String(seconds)}`, [seconds]);
  }

  async play(wav: SpokenWav): Promise<number> {
    const { pipeline, helper } = this.running;
    await this.stopCapture();
    await helper.command('test.setCaptureFile', { path: wav.path });
    const started = new Promise<number>((resolve) => {
      const stop = helper.on('capture.started', (data) => {
        stop();
        resolve(data.startedAtUptimeNs ?? 0);
      });
    });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    return started;
  }

  async stopCapture(): Promise<void> {
    const { pipeline, helper } = this.running;
    pipeline.send({ kind: 'close_microphone' });
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const status = await helper.command('capture.status');
      if (!status.capturing && !pipeline.diagnostics().capturing) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('the capture did not stop');
  }

  next<K extends VoiceEvent['kind']>(
    kind: K,
    after: number,
    timeoutMs: number,
    matches: (event: Extract<VoiceEvent, { kind: K }>) => boolean = () => true,
  ): Promise<{ event: Extract<VoiceEvent, { kind: K }>; uptimeNs: number }> {
    return waitFor(
      () => {
        const found = this.received.find(
          (each) =>
            each.uptimeNs >= after &&
            each.event.kind === kind &&
            matches(each.event as Extract<VoiceEvent, { kind: K }>),
        );
        return found as { event: Extract<VoiceEvent, { kind: K }>; uptimeNs: number } | undefined;
      },
      timeoutMs,
      `the ${kind} event`,
    );
  }

  async close(): Promise<void> {
    await this.running.stop();
    rmSync(this.root, { recursive: true, force: true });
  }
}

export async function waitFor<T>(
  probe: () => T | undefined | false,
  timeoutMs: number,
  what: string,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = probe();
    if (value !== undefined && value !== false) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export interface RuntimeOnRig {
  rig: Rig;
  brain: Brain;
  conversationIdleSeconds: number;
}

export interface RuntimeWatch {
  runtime: AssistantRuntime;
  conversationClosed: (timeoutMs: number) => Promise<true>;
}

export function startRuntimeOn({
  rig,
  brain,
  conversationIdleSeconds,
}: RuntimeOnRig): RuntimeWatch {
  let conversation: AssistantStatus['conversation'] = 'asleep';
  const runtime = createAssistantRuntime({
    voice: rig.running.pipeline,
    brain,
    settings: () => ({
      ...DEFAULT_ASSISTANT_SETTINGS,
      name: TEST_NAME,
      wakeByVoice: true,
      conversationIdleSeconds,
    }),
    persona: () => ({ prompt: '', honesty: 90, humor: 75 }),
    clock: realClock,
    newId: () => randomBytes(8).toString('hex'),
    onStatus: (status) => {
      conversation = status.conversation;
    },
    onCaption: () => undefined,
    onLevels: () => undefined,
    changeSettings: () => undefined,
    onDictation: () => undefined,
  });
  runtime.start();
  return {
    runtime,
    conversationClosed: (timeoutMs) =>
      waitFor(() => conversation !== 'open', timeoutMs, 'the conversation to close'),
  };
}
