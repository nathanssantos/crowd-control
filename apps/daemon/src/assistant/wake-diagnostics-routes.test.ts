import { manualClock } from '@crowd-control/assistant-runtime/testing';
import type { WakeDiagnosticsEvent, WakeHeard } from '@crowd-control/assistant-voice-pipeline';
import { ASSISTANT_WAKE_DIAGNOSTICS_ROUTE } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { FROM_THE_PANEL, SIGNED_IN, startTestServer, TEST_HOST } from '../server-testing.ts';
import { counter, createTestBench } from '../testing.ts';
import { type AssistantHost, createAssistantHost } from './assistant-host.ts';
import type { NativeVoice, NativeVoiceStart } from './native-voice.ts';
import { NO_WAKE_DIAGNOSTICS, WAKE_DIAGNOSTICS_NOT_TURNED_ON } from './wake-diagnostics-routes.ts';

const UNTIL_AT = '2026-11-30T10:05:00.000Z';

const MISSED: WakeHeard = {
  outcome: 'noWakePhrase',
  text: 'E aí, Taras',
  lonePhraseText: 'Ei, Taras.',
  seconds: 1.2,
  audioStartAt: '2026-11-30T10:00:01.000Z',
  audioEndAt: '2026-11-30T10:00:02.200Z',
};

interface FakeVoice extends NativeVoice {
  asked: boolean[];
  answerOn: string | null;
  hear: (heard: WakeHeard) => void;
}

function fakeVoice(): FakeVoice {
  const listeners = new Set<(event: WakeDiagnosticsEvent) => void>();
  const nothing = () => Promise.resolve(undefined);
  const fake: FakeVoice = {
    asked: [],
    answerOn: UNTIL_AT,
    listen: () => () => undefined,
    send: () => undefined,
    settingsChanged: () => undefined,
    showWindow: nothing,
    hideWindow: nothing,
    moveWindowToPerson: nothing,
    setWindowInteractive: nothing,
    setWindowMenu: nothing,
    listenWindow: () => () => undefined,
    audioDevices: () => null,
    listenAudioDevices: () => () => undefined,
    voices: () => Promise.resolve([]),
    installVoice: () => Promise.resolve({ installed: false, reason: 'network' }),
    diagnoseWake: (enabled) => {
      fake.asked.push(enabled);
      return Promise.resolve({ untilAt: enabled ? fake.answerOn : null });
    },
    listenWakeDiagnostics: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop: () => Promise.resolve(),
    hear: (heard) => {
      for (const listener of listeners) listener({ kind: 'heard', heard });
    },
  };
  return fake;
}

let running: { server: FastifyInstance; host: AssistantHost } | null = null;

afterEach(async () => {
  await running?.host.stop();
  await running?.server.close();
  running = null;
});

async function start(voice: FakeVoice | null) {
  const bench = createTestBench();
  const clock = manualClock();
  const nextId = counter();
  const built: AssistantHost[] = [];
  const startVoice = (): Promise<NativeVoiceStart> =>
    voice === null
      ? Promise.resolve({ available: false, reason: 'helper_missing', detail: 'no helper' })
      : Promise.resolve({ available: true, voice });
  const { server } = await startTestServer(bench, {
    assistant: (owner, settings) => {
      const host = createAssistantHost({
        mode: 'native',
        browseRoot: settings.browseRoot,
        manager: owner,
        store: bench.store,
        newId: () => `id-${String(nextId())}`,
        now: clock.now,
        clock,
        startVoice,
        log: () => undefined,
      });
      built.push(host);
      return host;
    },
  });
  const host = built[0];
  if (host === undefined) throw new Error('the host was not built');
  host.start();
  await server.ready();
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  running = { server, host };
  const turn = (on: boolean, headers: Record<string, string> = FROM_THE_PANEL) =>
    server.inject({
      method: 'POST',
      url: ASSISTANT_WAKE_DIAGNOSTICS_ROUTE,
      headers,
      payload: { on },
    });
  const read = (headers: Record<string, string> = SIGNED_IN) =>
    server.inject({ method: 'GET', url: ASSISTANT_WAKE_DIAGNOSTICS_ROUTE, headers });
  return { turn, read };
}

describe('the wake diagnostics route', () => {
  it('turning them on answers until when, and reading gives what was heard', async () => {
    const voice = fakeVoice();
    const { turn, read } = await start(voice);
    const turned = await turn(true);
    expect(turned.statusCode).toBe(200);
    expect(turned.json()).toEqual({ on: true, untilAt: UNTIL_AT, heard: [] });
    expect(voice.asked).toEqual([true]);
    voice.hear(MISSED);
    const reading = await read();
    expect(reading.statusCode).toBe(200);
    expect(reading.json()).toEqual({ on: true, untilAt: UNTIL_AT, heard: [MISSED] });
  });

  it('turning them off answers off and forgets what was heard', async () => {
    const voice = fakeVoice();
    const { turn, read } = await start(voice);
    await turn(true);
    voice.hear(MISSED);
    expect((await turn(false)).json()).toEqual({ on: false, untilAt: null, heard: [] });
    expect(voice.asked).toEqual([true, false]);
    expect((await read()).json()).toEqual({ on: false, untilAt: null, heard: [] });
  });

  it('a voice process that does not turn them on is refused', async () => {
    const voice = fakeVoice();
    voice.answerOn = null;
    const { turn } = await start(voice);
    const turned = await turn(true);
    expect(turned.statusCode).toBe(409);
    expect(turned.json()).toEqual(WAKE_DIAGNOSTICS_NOT_TURNED_ON);
  });

  it('without a running voice reading and turning are refused', async () => {
    const { turn, read } = await start(null);
    for (const answer of [await turn(true), await turn(false), await read()]) {
      expect(answer.statusCode).toBe(409);
      expect(answer.json()).toEqual(NO_WAKE_DIAGNOSTICS);
    }
  });

  it('reading needs the token, and turning also needs the panel origin', async () => {
    const voice = fakeVoice();
    const { turn, read } = await start(voice);
    expect((await read({ host: TEST_HOST })).statusCode).toBe(401);
    expect((await turn(true, SIGNED_IN)).statusCode).toBe(403);
    expect(voice.asked).toEqual([]);
  });
});
