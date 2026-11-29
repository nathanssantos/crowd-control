import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { AssistantHelper } from '@crowd-control/assistant-helper-client';
import { ASSISTANT_WIDGET_PATH, DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { LiveLog } from './liveLog.ts';
import type { LiveOptions } from './options.ts';
import { ensureMicrophone } from './permission.ts';
import { freePort, type PrivateService, ServiceClient, startPrivateService } from './service.ts';
import { ServiceFollower } from './serviceLog.ts';

const VOICE_READY_MS = 1000 * 120; // 2 min
const MICROPHONE_WAIT_MS = 1000 * 20; // 20 s
const MICROPHONE_LOST_MS = 1000 * 15; // 15 s
const WINDOW_WAIT_MS = 1000 * 10; // 10 s
const POLL_MS = 100;
const SNAPSHOT_SETTLE_MS = 700;
const ANNOUNCE_START_MS = 1000 * 10; // 10 s
const ANNOUNCE_END_MS = 1000 * 60; // 1 min
const LISTENING_ANNOUNCEMENT = 'Estou te ouvindo.';
const READY_WITHOUT_MICROPHONE = 'Estou pronto, sem microfone.';
const STOPPING_ANNOUNCEMENT = 'Desligando.';
const HELPER_FOLDER = 'h';
const EXIT_MICROPHONE_FAILED = 3;
const EXIT_OUTPUT_FAILED = 4;
const EXIT_UNAVAILABLE = 2;
export const EXIT_STOPPED = 130;

const VOICE_PROBLEM_LINES: Record<string, string> = {
  helper_missing: 'o ajudante nativo não está construído (pnpm helper:build)',
  voice_environment_missing: 'falta o ambiente de voz (o setup da voz)',
  models_missing: 'faltam os modelos de voz (o setup da voz)',
  voice_start_failed: 'a voz não subiu',
};

export function brainLine(options: Pick<LiveOptions, 'brain'>, claudeConfig: string): string {
  return options.brain === 'echo'
    ? 'Cérebro: eco. O assistente repete o que ouviu, sem modelo.'
    : `Cérebro: o Claude Code real, com a conta em uso (${claudeConfig}) e o modelo ${DEFAULT_ASSISTANT_SETTINGS.model}. Cada turno gasta o plano dessa conta.`;
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((done) => {
    execFile(command, args, (_error, stdout) => {
      done(stdout);
    });
  });
}

const FOOTPRINT_SCALE: Readonly<Record<string, number>> = { KB: 1 / 1024, MB: 1, GB: 1024 };

async function footprintMb(pid: number | undefined): Promise<number | null> {
  if (pid === undefined) return null;
  const output = await run('footprint', ['-p', String(pid)]);
  const match = /phys_footprint:\s*([\d.]+)\s*(KB|MB|GB)/u.exec(output);
  if (match === null) return null;
  const value = Number(match[1]);
  const scale = FOOTPRINT_SCALE[match[2] ?? ''] ?? 1;
  return Math.round(value * scale * 10) / 10;
}

interface Wait {
  timeoutMs: number;
  signal?: AbortSignal;
}

async function until(condition: () => boolean, { timeoutMs, signal }: Wait): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && signal?.aborted !== true) {
    if (condition()) return true;
    await delay(POLL_MS);
  }
  return condition();
}

export interface LiveResult {
  exitCode: number;
  logPath: string;
}

interface Running {
  log: LiveLog;
  helper: AssistantHelper;
  client: ServiceClient;
  follower: ServiceFollower;
  helperPid: number;
  print: (line: string) => void;
  snapshotFolder: string;
  stamp: string;
}

async function helperWindowId(running: Running): Promise<number | null> {
  const { windows } = await running.helper.command('window.list', { layers: 'all' });
  return windows.find((each) => each.pid === running.helperPid)?.windowId ?? null;
}

async function snapshot(running: Running, label: string): Promise<void> {
  const windowId = await helperWindowId(running);
  if (windowId === null) {
    running.log.entry('snapshot.missing', { label });
    return;
  }
  const file = join(running.snapshotFolder, `janela-${running.stamp}-${label}.png`);
  await run('screencapture', ['-x', '-o', `-l${String(windowId)}`, file]);
  const state = await running.helper.command('window.state');
  running.log.entry('snapshot', { label, file, mode: state.mode, frame: state.frame });
  running.print(`Foto da janela (${label}): ${file}`);
}

interface Announcement {
  text: string;
  whilePlaying?: () => Promise<void>;
}

async function announce(running: Running, { text, whilePlaying }: Announcement): Promise<void> {
  running.log.entry('announcement', { text });
  const refused = await running.client.announce(text);
  if (refused !== null) {
    running.log.entry('announcement.refused', { reason: refused });
    await whilePlaying?.();
    return;
  }
  const speaking = () => running.follower.status?.state === 'speaking';
  const started = await until(speaking, { timeoutMs: ANNOUNCE_START_MS });
  if (started && whilePlaying !== undefined) await whilePlaying();
  const finished = await until(() => !speaking(), { timeoutMs: ANNOUNCE_END_MS });
  running.log.entry('announcement.spoken', { started, finished });
}

async function snapshots(running: Running): Promise<void> {
  const settle = () => delay(SNAPSHOT_SETTLE_MS);
  await announce(running, {
    text: 'Esta é a janela compacta, com a linha da fala.',
    whilePlaying: async () => {
      await settle();
      await snapshot(running, 'compacta');
    },
  });
  await running.helper.command('window.perform', { action: 'window.maximize' });
  await settle();
  await announce(running, {
    text: 'E esta é a janela maximizada pelo comando do menu.',
    whilePlaying: async () => {
      await settle();
      await snapshot(running, 'maximizada');
    },
  });
  await running.helper.command('window.perform', { action: 'window.compact' });
}

interface SessionLog {
  log: LiveLog;
  logPath: string;
  logDirectory: string;
  stamp: string;
}

interface SessionResources {
  service: PrivateService | null;
  helper: AssistantHelper | null;
  page: string | null;
  leave: (() => void)[];
}

interface Session extends SessionLog {
  options: LiveOptions;
  repository: string;
  print: (line: string) => void;
  dataFolder: string;
  projectsFolder: string;
  follower: ServiceFollower;
  resources: SessionResources;
}

interface StartedService {
  service: PrivateService;
  client: ServiceClient;
}

function openSessionLog(repository: string): SessionLog {
  const logDirectory = join(repository, '.local', 'assistant-live');
  mkdirSync(logDirectory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-');
  const logPath = join(logDirectory, `sessao-${stamp}.jsonl`);
  const log = new LiveLog((line) => {
    appendFileSync(logPath, `${line}\n`);
  }, Date.now);
  return { log, logPath, logDirectory, stamp };
}

function sessionProjectsFolder(options: LiveOptions, dataFolder: string): string {
  return options.brain === 'real'
    ? resolve(options.projectsFolder ?? homedir())
    : join(dataFolder, 'projects');
}

function stoppedBy(
  stop: AbortSignal,
  { print, log, logPath }: Pick<Session, 'print' | 'log' | 'logPath'>,
): Promise<LiveResult> {
  return new Promise<LiveResult>((done) => {
    const asked = () => {
      print('Parando a sessão…');
      log.entry('session.stopped');
      done({ exitCode: EXIT_STOPPED, logPath });
    };
    if (stop.aborted) asked();
    else stop.addEventListener('abort', asked, { once: true });
  });
}

async function startService(session: Session): Promise<StartedService> {
  const { options, repository, dataFolder, projectsFolder, follower, log, resources } = session;
  const port = await freePort();
  log.entry('session.start', { options: { ...options }, port, projectsFolder });
  const service = await startPrivateService(
    {
      repository,
      dataFolder,
      port,
      brain: options.brain,
      projectsFolder,
      helperBinary: options.helperBinary === null ? null : resolve(options.helperBinary),
      ownerPid: process.pid,
    },
    (line) => {
      follower.stderr(line);
    },
  );
  resources.service = service;
  const client = new ServiceClient(service.address);
  resources.leave.push(
    await client.events((event) => {
      follower.event(event);
    }),
  );
  resources.leave.push(
    await client.levels((frame) => {
      follower.levels(frame);
    }),
  );
  await client.settings({
    assistant: {
      name: options.name,
      wakePhrases: options.wakePhrases,
      voice: options.voice,
      speechVolume: options.volume,
      wakeByVoice: options.microphone,
    },
  });
  for (const project of options.projects) await client.registerProject(resolve(project));
  return { service, client };
}

async function voiceUnavailable(session: Session): Promise<LiveResult | null> {
  const { follower, log, print, logPath } = session;
  const voiceReady = await until(() => follower.voiceSettled, { timeoutMs: VOICE_READY_MS });
  const problem = follower.status?.reason ?? null;
  if (voiceReady && (problem === null || !(problem in VOICE_PROBLEM_LINES))) return null;
  const line = problem === null ? 'a voz não ficou pronta em 2 min' : VOICE_PROBLEM_LINES[problem];
  print(`O assistente não subiu: ${line ?? problem ?? ''}.`);
  log.entry('unavailable', { reason: problem });
  log.summary(follower.summary());
  return { exitCode: EXIT_UNAVAILABLE, logPath };
}

async function attachHelper(
  session: Session,
): Promise<{ helper: AssistantHelper; helperPid: number }> {
  const { options, log, print, dataFolder, resources } = session;
  const helper = await AssistantHelper.attach(
    { dataDirectory: join(dataFolder, HELPER_FOLDER), pid: 0 },
    {
      logger: {
        warn: (message) => {
          log.entry('warning', { message });
        },
      },
    },
  );
  resources.helper = helper;
  const hello = await helper.command('helper.hello');
  if (options.glass !== null) {
    const { glass } = await helper.command('window.setGlass', { material: options.glass });
    print(`Vidro da janela compacta: ${glass.material}. Outros: ${glass.materials.join(', ')}.`);
    log.entry('window.glass', { material: glass.material });
  }
  return { helper, helperPid: hello.pid };
}

async function microphoneOn(session: Session, running: Running): Promise<boolean> {
  const { options, log, print } = session;
  let microphone = options.microphone;
  if (microphone) {
    const decision = await ensureMicrophone(running.helper, {
      io: { print, sleep: (ms) => delay(ms), now: Date.now },
      mayAsk: options.helperBinary === null,
    });
    log.entry('microphone.permission', { decision });
    microphone = decision === 'granted';
  }
  if (!microphone) await running.client.mute(true);
  return microphone;
}

async function showSessionWindow(
  session: Session,
  { running, service }: { running: Running; service: PrivateService },
): Promise<void> {
  const { options, follower, log, print, resources } = session;
  if (options.window === 'none') return;
  const page = `${service.address.origin}${ASSISTANT_WIDGET_PATH}`;
  resources.page = page;
  await running.client.showWindow(true);
  const shown = await until(() => follower.status?.window.visible === true, {
    timeoutMs: WINDOW_WAIT_MS,
  });
  if (options.window === 'window') {
    await running.helper.command('window.perform', { action: 'window.maximize' });
  }
  log.entry('window.page', { page, shown });
  print(
    shown
      ? 'A janela mostra a cara do serviço, a mesma página da aba e do widget.'
      : 'A janela não apareceu.',
  );
}

async function microphoneNeverLive(session: Session, running: Running): Promise<LiveResult | null> {
  const { follower, log, print, logPath, resources } = session;
  const heard = await until(() => follower.soundHeard, { timeoutMs: MICROPHONE_WAIT_MS });
  if (heard) {
    print('O microfone está recebendo som.');
    return null;
  }
  const reason =
    follower.status?.reason === 'microphone_permission'
      ? 'falta a permissão'
      : 'nenhum som chegou em 20 s';
  print(`O microfone não ligou (${reason}). A sessão vai terminar.`);
  log.entry('microphone.neverLive', { reason, status: follower.status?.reason ?? null });
  await announce(running, { text: 'O microfone não está mandando som. Vou parar.' });
  log.summary({ ...follower.summary(), page: resources.page, microphone: 'never live' });
  return { exitCode: EXIT_MICROPHONE_FAILED, logPath };
}

async function liveUntilEnd(
  session: Session,
  {
    running,
    service,
    microphone,
  }: { running: Running; service: PrivateService; microphone: boolean },
): Promise<LiveResult> {
  const { options, follower, log, print, logPath } = session;
  print(`Sessão no ar por ${String(options.durationSeconds)} s.`);
  const watching = new AbortController();
  const ending = await Promise.race([
    delay(options.durationSeconds * 1000).then(() => 'time' as const),
    microphoneLost(follower, { microphone, signal: watching.signal }).then(
      () => 'microphone' as const,
    ),
  ]);
  watching.abort();
  const memory = {
    serviceMb: await footprintMb(service.process.pid),
    helperMb: await footprintMb(running.helperPid),
  };
  const page = session.resources.page;
  if (ending === 'microphone') {
    print('O microfone ficou em silêncio e não voltou. A sessão vai terminar.');
    await announce(running, { text: 'O microfone ficou em silêncio. Vou parar.' });
    log.summary({ ...follower.summary(), page, memory, microphone: 'lost' });
    return { exitCode: EXIT_MICROPHONE_FAILED, logPath };
  }
  await announce(running, { text: STOPPING_ANNOUNCEMENT });
  const outputHeard = follower.maximumOutput > 0;
  if (!outputHeard) print('Nenhuma fala chegou aos alto-falantes.');
  log.summary({ ...follower.summary(), page, memory, maximumOutput: follower.maximumOutput });
  return { exitCode: outputHeard ? 0 : EXIT_OUTPUT_FAILED, logPath };
}

async function live(session: Session): Promise<LiveResult> {
  const { service, client } = await startService(session);
  const unavailable = await voiceUnavailable(session);
  if (unavailable !== null) return unavailable;
  const { helper, helperPid } = await attachHelper(session);
  const running: Running = {
    log: session.log,
    helper,
    client,
    follower: session.follower,
    helperPid,
    print: session.print,
    snapshotFolder: session.logDirectory,
    stamp: session.stamp,
  };
  const microphone = await microphoneOn(session, running);
  await showSessionWindow(session, { running, service });
  if (microphone) {
    const neverLive = await microphoneNeverLive(session, running);
    if (neverLive !== null) return neverLive;
  }
  if (session.options.snapshots) await snapshots(running);
  await announce(running, {
    text: microphone ? LISTENING_ANNOUNCEMENT : READY_WITHOUT_MICROPHONE,
  });
  return liveUntilEnd(session, { running, service, microphone });
}

export interface LiveSessionRun {
  repository: string;
  print: (line: string) => void;
  stop?: AbortSignal;
}

export async function runLiveSession(
  options: LiveOptions,
  { repository, print, stop = new AbortController().signal }: LiveSessionRun,
): Promise<LiveResult> {
  const sessionLog = openSessionLog(repository);
  const { log, logPath } = sessionLog;
  print(`Log desta sessão: ${logPath}`);
  if (!existsSync(join(repository, 'apps', 'web', 'dist', 'index.html'))) {
    print('Falta o build da página do serviço: rode pnpm --filter @crowd-control/web build.');
    log.entry('unavailable', { reason: 'web_build_missing' });
    return { exitCode: EXIT_UNAVAILABLE, logPath };
  }
  const dataFolder = mkdtempSync(join(tmpdir(), 'ccl-'));
  const projectsFolder = sessionProjectsFolder(options, dataFolder);
  mkdirSync(projectsFolder, { recursive: true });
  const claudeConfig = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
  print(brainLine(options, claudeConfig));
  const session: Session = {
    ...sessionLog,
    options,
    repository,
    print,
    dataFolder,
    projectsFolder,
    follower: new ServiceFollower(log, Date.now),
    resources: { service: null, helper: null, page: null, leave: [] },
  };
  const stopped = stoppedBy(stop, session);
  try {
    return await Promise.race([live(session), stopped]);
  } catch (error) {
    log.entry('error', { message: (error as Error).message });
    print(`A sessão falhou: ${(error as Error).message}`);
    log.summary({ ...session.follower.summary(), page: session.resources.page });
    return { exitCode: 1, logPath };
  } finally {
    await closeEverything(session);
    rmSync(dataFolder, { recursive: true, force: true });
    log.entry('session.end');
    print('Tudo parado e limpo.');
  }
}

async function microphoneLost(
  follower: ServiceFollower,
  { microphone, signal }: { microphone: boolean; signal: AbortSignal },
): Promise<void> {
  if (!microphone) return new Promise(() => undefined);
  for (;;) {
    const silent = await until(() => follower.microphoneSilent, {
      timeoutMs: 1000 * 60 * 60,
      signal,
    });
    if (!silent) return new Promise(() => undefined);
    const back = await until(() => !follower.microphoneSilent, {
      timeoutMs: MICROPHONE_LOST_MS,
      signal,
    });
    if (!back && follower.microphoneSilent) return;
  }
}

async function closeEverything({ options, log, print, resources }: Session): Promise<void> {
  const { helper, service } = resources;
  if (options.window !== 'none' && helper !== null && service !== null) {
    await new ServiceClient(service.address).showWindow(false).catch(() => undefined);
    await delay(500);
    const hello = await helper.command('helper.hello').catch(() => null);
    const listed = await helper.command('window.list', { layers: 'all' }).catch(() => null);
    const left = (listed?.windows ?? []).filter((each) => each.pid === hello?.pid).length;
    log.entry('window.gone', { count: left });
    print(left === 0 ? 'A janela saiu da tela.' : 'A janela continua na tela.');
  }
  for (const each of resources.leave) each();
  helper?.close();
  await service?.stop();
}
