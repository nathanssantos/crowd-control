import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createAssistantRuntime,
  type RuntimeClock,
  type VoiceCommand,
  type VoiceEvent,
  type VoicePipeline,
} from '@crowd-control/assistant-runtime';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import {
  MICROPHONE_SILENT_REASON,
  MICROPHONE_WENT_SILENT_REASON,
  type VoicePipelineController,
} from '../core.ts';
import { type RunningVoicePipeline, startVoicePipeline } from '../factory.ts';
import { type Correction, createEchoBrain } from './echoBrain.ts';
import { LiveLog } from './liveLog.ts';
import type { LiveOptions } from './options.ts';
import { liveMenu, PASS_CLICKS_ID } from './page.ts';
import { ensureMicrophone } from './permission.ts';
import { type LevelsServer, startLevelsServer } from './server.ts';
import { findServiceFacePage, serviceDataFolder } from './servicePage.ts';
import { isRunning } from '@crowd-control/assistant-helper-client';

const SPOKEN_TIMEOUT_MS = 1000 * 60; // 1 min
const MODELS_TIMEOUT_MS = 1000 * 120; // 2 min
const DEFAULT_MODELS = '.local/assistant-models';
const MICROPHONE_WAIT_MS = 1000 * 20; // 20 s
const MICROPHONE_LOST_MS = 1000 * 15; // 15 s
export const EXIT_MICROPHONE_FAILED = 3;
export const EXIT_OUTPUT_FAILED = 4;

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

const realClock: RuntimeClock = {
  now: () => new Date(),
  after: (delayMs, task) => {
    const timer = setTimeout(task, delayMs);
    return () => {
      clearTimeout(timer);
    };
  },
};

function newId(): string {
  return randomBytes(8).toString('hex');
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, (_error, stdout) => {
      resolve(stdout);
    });
  });
}

async function footprintMb(pid: number): Promise<number | null> {
  const output = await run('footprint', ['-p', String(pid)]);
  const match = /phys_footprint:\s*([\d.]+)\s*(KB|MB|GB)/u.exec(output);
  if (match === null) return null;
  const value = Number(match[1]);
  const scale = match[2] === 'KB' ? 1 / 1024 : match[2] === 'GB' ? 1024 : 1;
  return Math.round(value * scale * 10) / 10;
}

function waitForSpoken(pipeline: VoicePipeline, speechId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      leave();
      resolve(false);
    }, SPOKEN_TIMEOUT_MS);
    const leave = pipeline.listen((event) => {
      if (event.kind !== 'spoken' || event.speechId !== speechId) return;
      clearTimeout(timer);
      leave();
      resolve(event.completed);
    });
  });
}

async function waitForModels(running: RunningVoicePipeline): Promise<void> {
  const deadline = Date.now() + MODELS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const hello = (await running.voice.command('voice.hello').catch(() => null)) as {
      models?: Record<string, string>;
    } | null;
    if (hello?.models?.kokoro === 'ready' && hello.models.whisperSmall === 'ready') return;
    await delay(250);
  }
  throw new Error('os modelos de voz não ficaram prontos em 2 min');
}

function loggingPipeline(pipeline: VoicePipelineController, log: LiveLog): VoicePipeline {
  return {
    listen: (listener) => pipeline.listen(listener),
    send: (command: VoiceCommand) => {
      log.command(
        command.kind,
        command.kind === 'speak' ? { speechId: command.speechId, text: command.text } : {},
      );
      pipeline.send(command);
    },
  };
}

export interface LiveResult {
  exitCode: number;
  logPath: string;
}

export async function runLiveSession(
  options: LiveOptions,
  repository: string,
  print: (line: string) => void,
): Promise<LiveResult> {
  const logDirectory = join(repository, '.local', 'assistant-live');
  mkdirSync(logDirectory, { recursive: true });
  const logPath = join(
    logDirectory,
    `sessao-${new Date().toISOString().replace(/[:.]/gu, '-')}.jsonl`,
  );
  const log = new LiveLog((line) => {
    appendFileSync(logPath, `${line}\n`);
  }, Date.now);
  print(`Log desta sessão: ${logPath}`);
  const dataDirectory = mkdtempSync(join(tmpdir(), 'ccl-'));
  const settings = {
    name: options.name,
    wakePhrases: options.wakePhrases,
    voice: options.voice,
    glossary: [],
  };
  log.entry('session.start', { options: { ...options } });
  const start = await startVoicePipeline({
    repository,
    dataDirectory,
    modelsDirectory:
      options.modelsDirectory ?? process.env.ASSISTANT_VOICE_MODELS ?? DEFAULT_MODELS,
    settings: () => settings,
    clock: realClock,
    helper:
      options.helperBinary === null
        ? { mode: 'app' }
        : { mode: 'child', binary: options.helperBinary },
    logger: {
      warn: (message) => {
        log.entry('warning', { message });
      },
    },
  });
  if (!start.available) {
    print(`O assistente não subiu (${start.reason}): ${start.detail}`);
    log.entry('unavailable', { reason: start.reason, detail: start.detail });
    rmSync(dataDirectory, { recursive: true, force: true });
    return { exitCode: 2, logPath };
  }
  const running = start;
  const { pipeline, helper, voice } = running;
  let server: LevelsServer | null = null;
  let stopRuntime: (() => void) | null = null;
  let epochMinusUptimeMs = Number.POSITIVE_INFINITY;
  const calibrate = (uptimeNs: number) => {
    epochMinusUptimeMs = Math.min(epochMinusUptimeMs, Date.now() - uptimeNs / 1e6);
  };
  let maximumOutput = 0;
  const subscriptions = [
    helper.on('levels', (data, uptimeNs) => {
      calibrate(uptimeNs);
      maximumOutput = Math.max(maximumOutput, data.output);
      log.levels(data.input, data.output);
      server?.push({ input: data.input, output: data.output });
    }),
    helper.on('play.finished', (data, uptimeNs) => {
      calibrate(uptimeNs);
      log.entry('play.finished', { speech: data.speech, playedMs: data.playedMs });
    }),
  ];
  try {
    await waitForModels(running);
    await pipeline.setSpeechVolume(options.volume);
    if (options.say !== null) {
      const speechId = `say-${newId()}`;
      const spoken = waitForSpoken(pipeline, speechId);
      log.command('speak', { speechId, text: options.say });
      pipeline.send({ kind: 'speak', speechId, text: options.say, voice: options.voice });
      const completed = await spoken;
      log.entry('say.result', { completed, maximumOutput });
      print(
        completed
          ? `Falou: "${options.say}" (nível máximo de saída ${maximumOutput.toFixed(3)}).`
          : 'A fala não terminou.',
      );
      log.summary({ memoryMb: await memory(running) });
      return { exitCode: completed ? 0 : 1, logPath };
    }

    let microphone = options.microphone;
    if (microphone) {
      const decision = await ensureMicrophone(
        helper,
        { print, sleep: (ms) => delay(ms), now: Date.now },
        undefined,
        options.helperBinary === null,
      );
      log.entry('microphone.permission', { decision });
      microphone = decision === 'granted';
    }
    if (!microphone) pipeline.send({ kind: 'mute', muted: true });

    if (options.window !== 'none') {
      const servicePage =
        options.page === null
          ? findServiceFacePage(serviceDataFolder(process.env), { readText, isRunning })
          : null;
      const token = servicePage?.token ?? randomBytes(16).toString('hex');
      server =
        options.page === null && servicePage === null
          ? await startLevelsServer(options.name, token)
          : null;
      const pageUrl = options.page ?? servicePage?.url ?? server?.url ?? '';
      const pageSource =
        options.page !== null ? 'given' : servicePage !== null ? 'service' : 'local';
      log.entry('window.page', { source: pageSource, url: pageUrl });
      print(
        pageSource === 'service'
          ? 'A janela mostra a cara do serviço.'
          : pageSource === 'local'
            ? 'Nenhum serviço no ar: a janela mostra a página simples desta sessão.'
            : `A janela mostra ${pageUrl}.`,
      );
      let passClicks = false;
      pipeline.listenWindow((event) => {
        if (event.kind === 'changed') {
          log.entry('window.changed', {
            mode: event.state.mode,
            frame: event.state.frame,
            visible: event.state.visible,
            fullScreen: event.state.fullScreen,
          });
          return;
        }
        if (event.kind === 'loaded') {
          log.entry('window.loaded', { url: event.url });
          return;
        }
        log.entry('window.menuSelected', { id: event.id });
        if (event.id === PASS_CLICKS_ID) {
          passClicks = !passClicks;
          void pipeline.setWindowInteractive(!passClicks);
          void pipeline.setWindowMenu(liveMenu(passClicks));
        }
      });
      const frontBefore = (await helper.command('app.frontmost')).app?.name ?? null;
      await pipeline.setWindowMenu(liveMenu(passClicks));
      await pipeline.setWindowInteractive(true);
      await pipeline.showWindow({ url: pageUrl, token, mode: options.window });
      await delay(1500);
      const onScreen = await helperWindowsOnScreen(running);
      const frontAfter = (await helper.command('app.frontmost')).app?.name ?? null;
      log.entry('window.onScreen', {
        count: onScreen.length,
        windows: onScreen,
        frontAppBefore: frontBefore,
        frontAppAfter: frontAfter,
      });
      print(
        onScreen.length > 0
          ? 'A janela do assistente está na tela.'
          : 'A janela não apareceu na tela.',
      );
    }

    const corrections = new Map<string, Correction[]>();
    let lastSpeechEndAt: number | null = null;
    const answerSpeeches = new Set<string>();
    subscriptions.push(
      voice.listen((event) => {
        switch (event.name) {
          case 'wake':
            log.entry('wake', {
              phrase: event.data.phrase,
              text: event.data.text,
              confidence: event.data.confidence,
            });
            return;
          case 'utterance':
            corrections.set(event.data.text, event.data.corrections ?? []);
            lastSpeechEndAt = event.data.audioEndAt;
            log.entry('utterance', {
              text: event.data.text,
              rawText: event.data.rawText,
              corrections: event.data.corrections ?? [],
              source: event.data.source,
              overlappedOwnSpeech: event.data.overlappedOwnSpeech,
              audioStartAt: event.data.audioStartAt,
              audioEndAt: event.data.audioEndAt,
            });
            return;
          case 'speech.overAssistant':
            log.overAssistant({ speechId: event.data.speechId, audioAt: event.data.audioAt });
            return;
          default:
            return;
        }
      }),
      helper.on('play.started', (data, uptimeNs) => {
        calibrate(uptimeNs);
        if (!answerSpeeches.has(data.speech) || lastSpeechEndAt === null) return;
        const firstSoundAt = data.outputStartUptimeNs / 1e6 + epochMinusUptimeMs;
        log.answerDelay(Math.round(firstSoundAt - lastSpeechEndAt), { speech: data.speech });
        lastSpeechEndAt = null;
      }),
      pipeline.listen((event: VoiceEvent) => {
        if (event.kind === 'microphone_taken') log.entry('microphone.taken', { by: event.by });
        if (event.kind === 'microphone_released') log.entry('microphone.released');
      }),
    );
    const brain = createEchoBrain((text) => corrections.get(text) ?? []);
    const observed = loggingPipeline(pipeline, log);
    const runtime = createAssistantRuntime({
      voice: {
        listen: observed.listen,
        send: (command) => {
          if (command.kind === 'speak') answerSpeeches.add(command.speechId);
          observed.send(command);
        },
      },
      brain,
      settings: () => ({
        ...DEFAULT_ASSISTANT_SETTINGS,
        name: options.name,
        wakePhrases: options.wakePhrases,
        voice: options.voice,
        wakeByVoice: microphone,
      }),
      persona: () => ({ prompt: '', honesty: 90, humor: 75 }),
      clock: realClock,
      newId,
      onStatus: (status) => {
        log.entry('status', { state: status.state, microphoneOpen: status.microphoneOpen });
      },
      onCaption: () => undefined,
      onLevels: () => undefined,
      changeSettings: () => undefined,
      onDictation: () => undefined,
    });
    const watch = watchHealth(pipeline, log, print);
    subscriptions.push(watch.leave);
    runtime.start();
    stopRuntime = () => {
      runtime.dispose();
    };

    if (microphone) {
      const live = await watch.microphoneLive(MICROPHONE_WAIT_MS);
      if (!live) {
        const reason = pipeline.health().microphoneReason ?? 'sem resposta';
        print(`O microfone não ligou (${spokenReason(reason)}). A sessão vai terminar.`);
        log.entry('microphone.neverLive', { reason });
        await announce(
          pipeline,
          log,
          options,
          reason === MICROPHONE_SILENT_REASON
            ? 'O microfone só entrega silêncio. Vou parar.'
            : 'Não consegui ligar o microfone. Vou parar.',
        );
        log.summary({ memoryMb: await memory(running), microphone: 'never live' });
        return { exitCode: EXIT_MICROPHONE_FAILED, logPath };
      }
    }
    const phrase = options.wakePhrases[0]?.replaceAll('{nome}', options.name) ?? options.name;
    await announce(
      pipeline,
      log,
      options,
      microphone
        ? `${options.name} está ouvindo. Diga ${phrase} e o seu pedido.`
        : `${options.name} está pronto, sem microfone.`,
    );
    print(
      `Sessão no ar por ${String(options.durationSeconds)} s${microphone ? ', com o microfone recebendo áudio' : ', sem microfone'}.`,
    );
    const ending = await Promise.race([
      waitForEnd(options.durationSeconds * 1000).then(() => 'time' as const),
      watch.microphoneLost(MICROPHONE_LOST_MS).then(() => 'microphone' as const),
    ]);
    runtime.dispose();
    stopRuntime = null;
    if (ending === 'microphone') {
      print('Perdi o microfone e ele não voltou. A sessão vai terminar.');
      await announce(pipeline, log, options, 'Perdi o microfone. Vou parar.');
      log.summary({ memoryMb: await memory(running), microphone: 'lost' });
      return { exitCode: EXIT_MICROPHONE_FAILED, logPath };
    }
    await announce(pipeline, log, options, `${options.name} parou de ouvir.`);
    const outputFailed =
      pipeline.health().output === 'failed' || pipeline.health().output === 'unknown';
    if (outputFailed) print('Nenhuma fala chegou aos alto-falantes.');
    log.summary({ memoryMb: await memory(running), output: pipeline.health().output });
    return { exitCode: outputFailed ? EXIT_OUTPUT_FAILED : 0, logPath };
  } catch (error) {
    log.entry('error', { message: (error as Error).message });
    print(`A sessão falhou: ${(error as Error).message}`);
    return { exitCode: 1, logPath };
  } finally {
    stopRuntime?.();
    for (const leave of subscriptions) leave();
    if (options.window !== 'none' && options.say === null) {
      await pipeline.hideWindow().catch(() => undefined);
      await delay(500);
      const left = await helperWindowsOnScreen(running).catch(() => []);
      log.entry('window.gone', { count: left.length });
      print(left.length === 0 ? 'A janela saiu da tela.' : 'A janela continua na tela.');
    }
    await server?.close();
    await running.stop();
    rmSync(dataDirectory, { recursive: true, force: true });
    log.entry('session.end');
    print('Tudo parado e limpo.');
  }
}

async function helperWindowsOnScreen(
  running: RunningVoicePipeline,
): Promise<{ layer: number; bounds: unknown }[]> {
  const { windows } = await running.helper.command('window.list', { layers: 'all' });
  return windows
    .filter((each) => each.pid === running.helper.pid)
    .map((each) => ({ layer: each.layer, bounds: each.bounds }));
}

async function announce(
  pipeline: VoicePipelineController,
  log: LiveLog,
  options: LiveOptions,
  text: string,
): Promise<void> {
  const speechId = `live-${newId()}`;
  const spoken = waitForSpoken(pipeline, speechId);
  log.command('speak', { speechId, text });
  pipeline.send({ kind: 'speak', speechId, text, voice: options.voice });
  await spoken;
}

interface HealthWatch {
  microphoneLive: (timeoutMs: number) => Promise<boolean>;
  microphoneLost: (graceMs: number) => Promise<void>;
  leave: () => void;
}

const MICROPHONE_LINES: Record<string, string> = {
  starting: 'Ligando o microfone…',
  live: 'O microfone está recebendo áudio.',
  off: 'O microfone está desligado.',
};

const REASON_LINES: Record<string, string> = {
  [MICROPHONE_SILENT_REASON]: 'ele só entrega silêncio',
  [MICROPHONE_WENT_SILENT_REASON]: 'ele ficou em silêncio',
};

export function spokenReason(reason: string): string {
  return REASON_LINES[reason] ?? reason;
}

function watchHealth(
  pipeline: VoicePipelineController,
  log: LiveLog,
  print: (line: string) => void,
): HealthWatch {
  const waiters = new Set<() => void>();
  const leave = pipeline.listenHealth((event) => {
    log.entry('health', { part: event.kind, state: event.state, reason: event.reason });
    if (event.kind === 'microphone') {
      print(
        event.state === 'failed'
          ? `O microfone falhou: ${spokenReason(event.reason ?? 'sem motivo')}. Tentando de novo.`
          : (MICROPHONE_LINES[event.state] ?? event.state),
      );
    } else if (event.state === 'failed') {
      print(`A fala não chegou aos alto-falantes: ${event.reason ?? 'sem motivo'}.`);
    }
    for (const wake of [...waiters]) wake();
  });
  const until = (condition: () => boolean, timeoutMs: number) =>
    new Promise<boolean>((resolve) => {
      if (condition()) {
        resolve(true);
        return;
      }
      const timer = setTimeout(() => {
        waiters.delete(check);
        resolve(false);
      }, timeoutMs);
      timer.unref();
      const check = () => {
        if (!condition()) return;
        clearTimeout(timer);
        waiters.delete(check);
        resolve(true);
      };
      waiters.add(check);
    });
  return {
    microphoneLive: (timeoutMs) => until(() => pipeline.health().microphone === 'live', timeoutMs),
    microphoneLost: async (graceMs) => {
      for (;;) {
        await until(() => pipeline.health().microphone === 'failed', 1000 * 60 * 60);
        if (!(await until(() => pipeline.health().microphone === 'live', graceMs))) return;
      }
    },
    leave,
  };
}

function waitForEnd(durationMs: number): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      process.off('SIGINT', finish);
      process.off('SIGTERM', finish);
      resolve();
    };
    const timer = setTimeout(finish, durationMs);
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
  });
}

async function memory(running: RunningVoicePipeline): Promise<Record<string, number | null>> {
  const hello = (await running.voice.command('voice.hello').catch(() => null)) as {
    pid?: number;
    children?: { model: string; pid: number }[];
  } | null;
  const result: Record<string, number | null> = { helper: await footprintMb(running.helper.pid) };
  if (typeof hello?.pid === 'number') result.voiceProcess = await footprintMb(hello.pid);
  for (const child of hello?.children ?? [])
    result[`${child.model}-${String(child.pid)}`] = await footprintMb(child.pid);
  return result;
}
