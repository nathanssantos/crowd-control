import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AssistantHelper,
  type ConnectionState,
  type EventData,
  type EventName,
  HelperCommandError,
  HelperProtocolError,
  waitForExit,
} from './index.ts';

const helperFolder = fileURLToPath(new URL('../../../native/helper/', import.meta.url));
const binary =
  process.env.CROWD_CONTROL_HELPER_BINARY ??
  join(helperFolder, '.build/debug/crowd-control-helper');
const launchScript = join(helperFolder, 'launch.sh');

const started: AssistantHelper[] = [];
const folders: string[] = [];

function dataFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'cct-'));
  folders.push(folder);
  return folder;
}

async function startTestHelper(
  extra: { captureFile?: string; ownerPid?: number } = {},
): Promise<AssistantHelper> {
  const helper = await AssistantHelper.start(
    { mode: 'test', binary, dataDirectory: dataFolder(), ...extra },
    { reconnectDelayMs: 100, logger: { warn: () => undefined } },
  );
  started.push(helper);
  return helper;
}

function tone(frequency: number, seconds: number, sampleRate: number): Buffer {
  const frames = Math.round(seconds * sampleRate);
  const pcm = Buffer.alloc(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    pcm.writeInt16LE(
      Math.round(0.4 * 32767 * Math.sin((2 * Math.PI * frequency * frame) / sampleRate)),
      frame * 2,
    );
  }
  return pcm;
}

function wavFile(folder: string, pcm: Buffer, sampleRate: number): string {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  const path = join(folder, 'input.wav');
  writeFileSync(path, Buffer.concat([header, pcm]));
  return path;
}

function nextEvent<E extends EventName>(
  helper: AssistantHelper,
  name: E,
  matches: (data: EventData<E>) => boolean = () => true,
): Promise<EventData<E>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`no ${name} event`));
    }, 5_000);
    const stop = helper.on(name, (data) => {
      if (!matches(data)) return;
      clearTimeout(timer);
      stop();
      resolve(data);
    });
  });
}

afterEach(async () => {
  for (const helper of started.splice(0)) await helper.stop();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('the TypeScript client against the real helper in test mode', () => {
  it('starts the helper, answers typed commands and stops it with its sockets', async () => {
    const helper = await startTestHelper();
    const hello = await helper.command('helper.hello');
    expect(hello.mode).toBe('test');
    expect(hello.name).toBe('Crowd Control');
    expect(hello.playbackSampleRates).toEqual([16_000, 24_000]);
    const permissions = await helper.command('permissions.status', { includeNotifications: false });
    expect(permissions.notifications).toBe('notChecked');
    await helper.stop();
    started.splice(started.indexOf(helper), 1);
    expect(await waitForExit(helper.pid, 3_000)).toBe(true);
    expect(existsSync(helper.sockets.control)).toBe(false);
  });

  it('a helper failure becomes a typed error, and bad params never leave the client', async () => {
    const helper = await startTestHelper();
    const failure = await helper
      .command('window.focus', { windowId: 0 })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(HelperCommandError);
    expect((failure as HelperCommandError).code).toBe('window.notFound');
    await expect(helper.command('play.duck', { level: 2 })).rejects.toBeInstanceOf(
      HelperProtocolError,
    );
  });

  it('events arrive typed to their listeners', async () => {
    const helper = await startTestHelper();
    await helper.command('hotkey.set', {
      key: 'F19',
      modifiers: ['control', 'option', 'command', 'shift'],
    });
    const pressed = nextEvent(helper, 'hotkey.pressed');
    await helper.command('test.injectHotkey', { phase: 'pressed' });
    expect((await pressed).hotkey?.key).toBe('f19');
    await helper.command('hotkey.clear');
  });

  it('capture streams 16 kHz PCM and the clock that maps it to the helper clock', async () => {
    const folder = dataFolder();
    const helper = await startTestHelper({
      captureFile: wavFile(folder, tone(300, 1, 48_000), 48_000),
    });
    const capture = helper.openCapture();
    let bytes = 0;
    capture.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
    });
    await new Promise((resolve) => capture.once('connect', resolve));
    const clock = nextEvent(helper, 'capture.clock');
    const stopped = nextEvent(helper, 'capture.stopped');
    const start = await helper.command('capture.start');
    expect((await clock).frame).toBe(0);
    expect((await clock).uptimeNs).toBe(start.startedAtUptimeNs);
    expect((await stopped).reason).toBe('sourceEnded');
    await new Promise((resolve) => setTimeout(resolve, 100));
    capture.destroy();
    expect(Math.abs(bytes - 32_000)).toBeLessThan(1_600);
  });

  it('a 24 kHz stream with a speech id plays and reports its timeline', async () => {
    const helper = await startTestHelper();
    const startedEvent = nextEvent(helper, 'play.started', (data) => data.speech === 'ts-1');
    const finished = nextEvent(helper, 'play.finished', (data) => data.speech === 'ts-1');
    const playback = await helper.openPlayback({ sampleRate: 24_000, speech: 'ts-1' });
    await playback.write(tone(440, 0.4, 24_000));
    await playback.end();
    const begin = await startedEvent;
    expect(begin.sampleRate).toBe(24_000);
    const end = await finished;
    expect(Math.abs((end.playedMs ?? 0) - 400)).toBeLessThan(2);
    expect(
      Math.abs(((end.outputEndUptimeNs ?? 0) - begin.outputStartUptimeNs) / 1e6 - 400),
    ).toBeLessThan(2);
  });

  it('reconnects and starts the helper again when it dies', async () => {
    const helper = await startTestHelper();
    const firstPid = helper.pid;
    const states: ConnectionState[] = [];
    const connectedAgain = new Promise<void>((resolve) => {
      helper.onConnectionChange((state) => {
        states.push(state);
        if (state === 'connected') resolve();
      });
    });
    process.kill(firstPid, 'SIGKILL');
    await connectedAgain;
    expect(states).toEqual(['reconnecting', 'connected']);
    expect(helper.pid).not.toBe(firstPid);
    expect((await helper.command('helper.hello')).pid).toBe(helper.pid);
  });

  it('the helper stops on its own when its owner exits', async () => {
    const owner = spawn('/bin/sleep', ['1']);
    const helper = await AssistantHelper.start(
      { mode: 'test', binary, dataDirectory: dataFolder(), ownerPid: owner.pid! },
      { reconnectAttempts: 0, logger: { warn: () => undefined } },
    );
    expect(await waitForExit(helper.pid, 6_000)).toBe(true);
    helper.close();
  });
});

describe('the TypeScript client against the real app', () => {
  it('launches Crowd Control.app through LaunchServices, with launchd as its parent', async () => {
    const helper = await AssistantHelper.start(
      { mode: 'app', launchScript, dataDirectory: dataFolder() },
      { logger: { warn: () => undefined } },
    );
    started.push(helper);
    const hello = await helper.command('helper.hello');
    expect(hello.mode).toBe('live');
    expect(hello.bundleIdentifier).toBe('local.crowd-control.helper');
    expect(
      execFileSync('ps', ['-o', 'ppid=', '-p', String(helper.pid)], { encoding: 'utf8' }).trim(),
    ).toBe('1');
  });
});
