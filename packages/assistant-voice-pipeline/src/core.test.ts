import { describe, expect, it } from 'vitest';
import { CONTINUE_WINDOW_MS } from '@crowd-control/assistant-runtime';
import {
  CAPTURE_RETRY_DELAYS_MS,
  ECHO_TAIL_MS,
  FIRST_AUDIO_MS,
  WAKE_REQUEST_WAIT_MS,
  LONGEST_TEXT_WAIT_MS,
  MICROPHONE_ASKING_REASON,
  MICROPHONE_PERMISSION_REASON,
  MICROPHONE_UNASKED_REASON,
  PERMISSION_RECHECK_MS,
  SILENT_MICROPHONE_MS,
  OUTPUT_START_MS,
  VOICE_CAPTURE_WAIT_MS,
  createPipelineCore,
  DUCK_LEVEL,
  type PipelineSettings,
  TAP_MS,
  TAP_TIMEOUT_SECONDS,
  VOICE_INSTALL_WAIT_MS,
} from './core.ts';
import { PERMISSION_ANSWER_POLL_MS, PERMISSION_ANSWER_WAIT_MS } from './microphone-permission.ts';
import { VoiceCommandError } from './voiceCommandError.ts';
import { collect, FakeHelper, FakeVoice, ManualClock, settle } from './testing-fakes.ts';

const SETTINGS: PipelineSettings = {
  name: 'Vega',
  wakePhrases: ['ei {nome}', 'ô {nome}'],
  voice: 'pm_santa',
  glossary: ['loja'],
};

const MICROPHONE_CHURN_ROUNDS = 200;

async function churnTheMicrophone(pipeline: ReturnType<typeof createPipelineCore>) {
  pipeline.send({ kind: 'open_microphone', glossary: [] });
  await settle();
  for (let round = 0; round < MICROPHONE_CHURN_ROUNDS; round += 1) {
    pipeline.send({ kind: 'close_microphone' });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
  }
  await settle();
}

const FAINT_EVIDENCE = {
  voicedFrames: 12,
  speechProbability: 0.556,
  levelDb: -42.3,
  floorDb: -47.5,
  snrDb: 5.2,
};

async function started(
  options: { captureConnected?: boolean; hotkey?: boolean; rates?: number[] } = {},
) {
  const helper = new FakeHelper();
  const voice = new FakeVoice();
  const clock = new ManualClock();
  const warnings: string[] = [];
  const infos: string[] = [];
  if (options.rates !== undefined) helper.playbackSampleRates = options.rates;
  voice.captureConnected = options.captureConnected ?? true;
  let settings = SETTINGS;
  const pipeline = createPipelineCore({
    helper,
    voice,
    clock,
    settings: () => settings,
    logger: { warn: (message) => warnings.push(message), info: (message) => infos.push(message) },
    ...(options.hotkey === false
      ? {}
      : { hotkey: { key: 'F19', modifiers: ['control', 'option'] } }),
  });
  const events = collect(pipeline.listen);
  await pipeline.start();
  await settle();
  return {
    helper,
    voice,
    clock,
    pipeline,
    events,
    warnings,
    infos,
    changeSettings: (next: Partial<PipelineSettings>) => {
      settings = { ...settings, ...next };
    },
  };
}

describe('starting the pipeline', () => {
  it('reads the helper, registers the hotkey and configures the voice at 24 kHz with the settings', async () => {
    const { helper, voice } = await started();
    expect(helper.names()).toEqual([
      'helper.hello',
      'hotkey.set',
      'play.setVolume',
      'capture.setVoiceProcessing',
      'audio.setPreferredDevices',
    ]);
    expect(helper.last('hotkey.set')).toEqual({ key: 'F19', modifiers: ['control', 'option'] });
    expect(voice.last('configure')).toEqual({
      name: 'Vega',
      wakePhrases: ['ei {nome}', 'ô {nome}'],
      glossary: ['loja'],
      voice: 'pm_santa',
      playbackSampleRate: 24_000,
      echoCancelled: true,
    });
    expect(voice.last('wake.set')).toEqual({ enabled: false });
  });

  it('a helper that plays only 16 kHz keeps the voice at 16 kHz, and no hotkey means none is set', async () => {
    const { helper, voice } = await started({ rates: [16_000], hotkey: false });
    expect(voice.last('configure')?.playbackSampleRate).toBe(16_000);
    expect(helper.names()).not.toContain('hotkey.set');
  });
});

const pushToTalkCommands = (voice: { names: () => string[] }) =>
  voice.names().filter((name) => name.startsWith('ptt.'));

describe('the microphone', () => {
  it('says when the capture starts delivering audio and when it stops, and answers whether it flows now', async () => {
    const { helper, pipeline, events } = await started();
    let release: () => void = () => undefined;
    helper.delays.set(
      'capture.start',
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.names()).toContain('capture.start');
    expect(pipeline.captureFlowing()).toBe(false);
    expect(events).toEqual([]);
    release();
    await settle();
    expect(pipeline.captureFlowing()).toBe(true);
    expect(events).toEqual([{ kind: 'capture_flowing', flowing: true }]);
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    expect(pipeline.captureFlowing()).toBe(false);
    expect(events).toEqual([
      { kind: 'capture_flowing', flowing: true },
      { kind: 'capture_flowing', flowing: false },
    ]);
  });

  it('opens and closes the capture when the runtime asks', async () => {
    const { helper, pipeline } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.last('capture.start')).toEqual({ voiceProcessing: true });
    expect(pipeline.diagnostics().capturing).toBe(true);
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    expect(helper.names().at(-1)).toBe('capture.stop');
    expect(pipeline.diagnostics().capturing).toBe(false);
  });

  it('every capture start first tells the voice process that a new capture begins', async () => {
    const { helper, voice, pipeline } = await started();
    for (let round = 0; round < 2; round += 1) {
      pipeline.send({ kind: 'open_microphone', glossary: [] });
      await settle();
      pipeline.send({ kind: 'close_microphone' });
      await settle();
    }
    expect(voice.names().filter((name) => name === 'capture.reset')).toHaveLength(2);
    expect(helper.names().filter((name) => name === 'capture.start')).toHaveLength(2);
  });

  it('a close that arrives while the voice process resets keeps the capture closed', async () => {
    const { helper, voice, pipeline } = await started();
    const send = voice.command.bind(voice);
    let finishReset: () => void = () => undefined;
    voice.command = (name, params) =>
      name === 'capture.reset'
        ? new Promise<void>((resolve) => {
            finishReset = resolve;
          }).then(() => send(name, params))
        : send(name, params);
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    pipeline.send({ kind: 'close_microphone' });
    finishReset();
    await settle();
    expect(helper.names()).not.toContain('capture.start');
    expect(pipeline.diagnostics().capturing).toBe(false);
  });

  it('waits for the voice process to hear the capture socket before starting the capture', async () => {
    const { helper, voice, pipeline } = await started({ captureConnected: false });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.names()).not.toContain('capture.start');
    voice.emit({ name: 'audio.capture', at: 1, data: { connected: true } });
    await settle();
    expect(helper.names()).toContain('capture.start');
  });

  it('mute releases the device even while the runtime wants it, and unmute takes it again', async () => {
    const { helper, pipeline } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    pipeline.send({ kind: 'mute', muted: true });
    await settle();
    expect(helper.names().at(-1)).toBe('capture.stop');
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.names().at(-1)).toBe('capture.stop');
    pipeline.send({ kind: 'mute', muted: false });
    await settle();
    expect(helper.names().at(-1)).toBe('capture.start');
  });

  it('a capture that is already running counts as running, and another failure is logged', async () => {
    const { helper, pipeline, warnings } = await started();
    helper.failures.set('capture.start', { code: 'capture.alreadyRunning', message: 'running' });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(pipeline.diagnostics().capturing).toBe(true);
    expect(warnings).toEqual([]);
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    helper.failures.set('capture.start', { code: 'capture.failed', message: 'no device' });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(pipeline.diagnostics().capturing).toBe(false);
    expect(warnings).toEqual(['capture.start: no device']);
  });

  it('a capture the helper ended on its own starts again on the next open', async () => {
    const { helper, pipeline } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    helper.emit('capture.stopped', { reason: 'sourceEnded', heldByThisProcess: false });
    expect(pipeline.diagnostics().capturing).toBe(false);
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.names().filter((name) => name === 'capture.start')).toHaveLength(2);
  });
});

describe('the wake phrase', () => {
  it('turns the voice process wake on and off, and reconfigures only when the settings changed', async () => {
    const { voice, pipeline, changeSettings } = await started();
    const configures = () => voice.names().filter((name) => name === 'configure').length;
    pipeline.send({ kind: 'wake_by_voice', enabled: true, phrases: ['ei Vega'] });
    await settle();
    expect(voice.last('wake.set')).toEqual({ enabled: true });
    expect(configures()).toBe(1);
    changeSettings({ name: 'Nina' });
    pipeline.send({ kind: 'wake_by_voice', enabled: true, phrases: ['ei Nina'] });
    await settle();
    expect(configures()).toBe(2);
    expect(voice.last('configure')?.name).toBe('Nina');
    changeSettings({ glossary: ['loja', 'deploy'] });
    pipeline.settingsChanged();
    await settle();
    expect(voice.last('configure')?.glossary).toEqual(['loja', 'deploy']);
    changeSettings({ endOfSpeechMs: 1500 });
    pipeline.settingsChanged();
    await settle();
    expect(voice.last('configure')?.endOfSpeechMs).toBe(1500);
    expect(voice.last('configure')).not.toHaveProperty('rate');
    changeSettings({ rate: 1.15 });
    pipeline.settingsChanged();
    await settle();
    expect(voice.last('configure')?.rate).toBeCloseTo(1.15);
  });

  it('a wake heard at the end of an utterance says that its request follows', async () => {
    const { voice, events } = await started();
    voice.emit({
      name: 'wake',
      at: 1_000,
      data: { phrase: 'ei Vega', audioEndAt: 2_000, utteranceId: 'u1' },
    });
    voice.emit({ name: 'wake', at: 3_000, data: { phrase: 'ô Vega' } });
    voice.emit({ name: 'wake', at: 4_000, data: { phrase: 'oi Vega', utteranceId: null } });
    expect(events.filter((event) => event.kind === 'wake')).toEqual([
      { kind: 'wake', phrase: 'ei Vega', at: new Date(2_000).toISOString(), requestFollows: true },
      { kind: 'wake', phrase: 'ô Vega', at: new Date(3_000).toISOString() },
      { kind: 'wake', phrase: 'oi Vega', at: new Date(4_000).toISOString() },
    ]);
  });

  it('voice events become port events with ISO times', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'wake', at: 1_000, data: { phrase: 'ei Vega', audioEndAt: 2_000 } });
    voice.emit({ name: 'wake', at: 3_000, data: { phrase: 'ô Vega' } });
    voice.emit({
      name: 'utterance',
      at: 4_000,
      data: {
        id: 'u1',
        text: 'abre o loop',
        source: 'wake',
        audioStartAt: 3_000,
        audioEndAt: 4_000,
        overlappedOwnSpeech: true,
      },
    });
    expect(events).toEqual([
      { kind: 'wake', phrase: 'ei Vega', at: new Date(2_000).toISOString() },
      { kind: 'wake', phrase: 'ô Vega', at: new Date(3_000).toISOString() },
      {
        kind: 'utterance',
        utterance: {
          id: 'u1',
          text: 'abre o loop',
          capturedAt: new Date(4_000).toISOString(),
          source: 'microphone',
          overlapsAssistantSpeech: true,
        },
      },
    ]);
  });

  it('speech over the assistant is announced once, at once, and its end follows', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'speech.overAssistant', at: 1, data: { speechId: 's1', audioAt: 5_000 } });
    voice.emit({ name: 'speech.started', at: 2, data: { audioAt: 5_000, overAssistant: true } });
    voice.emit({ name: 'speech.ended', at: 3, data: { audioStartAt: 5_000, audioEndAt: 6_000 } });
    voice.emit({ name: 'speech.started', at: 4, data: { audioAt: 7_000, overAssistant: false } });
    expect(events).toEqual([
      { kind: 'speech_started', at: new Date(5_000).toISOString(), overlapsAssistant: true },
      { kind: 'speech_ended', at: new Date(6_000).toISOString() },
      { kind: 'speech_started', at: new Date(7_000).toISOString(), overlapsAssistant: false },
    ]);
  });

  it('events the pipeline does not use change nothing', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'speak.started', at: 1, data: { id: 's1' } });
    voice.emit({ name: 'model.state', at: 1, data: { model: 'kokoro', state: 'ready' } });
    expect(events).toEqual([]);
  });

  it('a transcription that fails reaches the port as a dropped capture, so a held sentence stops waiting', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'error', at: 1, data: { code: 'transcription.failed', message: 'x' } });
    expect(events).toEqual([{ kind: 'utterance_dropped', reason: 'transcription.failed' }]);
  });
});

describe('speaking', () => {
  it('speak goes to the voice process, and the helper says when it was heard', async () => {
    const { helper, voice, pipeline, events } = await started();
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'O build passou.', voice: 'pm_alex' });
    await settle();
    expect(voice.last('speak')).toEqual({ id: 'a1', text: 'O build passou.', voice: 'pm_alex' });
    pipeline.send({ kind: 'speak', speechId: 'a2', text: 'Devagar.', voice: 'pm_alex', rate: 0.8 });
    await settle();
    expect(voice.last('speak')).toEqual({
      id: 'a2',
      text: 'Devagar.',
      voice: 'pm_alex',
      rate: 0.8,
    });
    expect(pipeline.diagnostics().pendingSpeeches).toEqual(['a1', 'a2']);
    helper.emit('play.started', {
      speech: 'a1',
      sampleRate: 24_000,
      outputStartUptimeNs: 10.4,
      audibleFromUptimeNs: 20.6,
      outputLatencyNs: 0,
      clock: 'offlineRender',
    });
    helper.emit('play.finished', {
      speech: 'a1',
      playedMs: 900,
      outputEndUptimeNs: 30,
      audibleUntilUptimeNs: 40.2,
      outputLatencyNs: 0,
      clock: 'offlineRender',
    });
    await settle();
    expect(
      voice.sent.filter((each) => each.name === 'playback.timing').map((each) => each.params),
    ).toEqual([
      { speech: 'a1', audibleFromUptimeNs: 21 },
      { speech: 'a1', audibleUntilUptimeNs: 40 },
    ]);
    expect(events).toEqual([{ kind: 'spoken', speechId: 'a1', completed: true }]);
  });

  it('a stop or a timing without a speech relays nothing', async () => {
    const { helper, voice } = await started();
    helper.emit('play.stopped', {
      wasPlaying: false,
      silencedAfterMs: 0,
      method: 'notPlaying',
      droppedStream: false,
      speech: null,
      playedMs: null,
      outputEndUptimeNs: null,
      audibleUntilUptimeNs: null,
      outputLatencyNs: 0,
      clock: null,
    });
    helper.emit('play.finished', {
      speech: 's9',
      playedMs: 0,
      outputEndUptimeNs: null,
      audibleUntilUptimeNs: null,
      outputLatencyNs: 0,
      clock: null,
    });
    await settle();
    expect(voice.names()).not.toContain('playback.timing');
  });

  it('a stop relays where the speech was cut', async () => {
    const { helper, voice } = await started();
    helper.emit('play.stopped', {
      wasPlaying: true,
      silencedAfterMs: 5,
      method: 'observedRenderedSilence',
      droppedStream: true,
      speech: 'a2',
      playedMs: 300,
      outputEndUptimeNs: 50,
      audibleUntilUptimeNs: 60,
      outputLatencyNs: 10,
      clock: 'offlineRender',
    });
    await settle();
    expect(voice.last('playback.timing')).toEqual({ speech: 'a2', audibleUntilUptimeNs: 60 });
  });

  it('stop_speaking stops synthesis and sound, and every cut speech is spoken(false)', async () => {
    const { helper, voice, pipeline, events } = await started();
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'Um.', voice: 'pm_alex' });
    pipeline.send({ kind: 'speak', speechId: 'a2', text: 'Dois.', voice: 'pm_alex' });
    voice.stopped = ['a2', 'a3'];
    pipeline.send({ kind: 'stop_speaking' });
    await settle();
    expect(voice.names()).toContain('speak.stop');
    expect(helper.names()).toContain('play.stop');
    expect(events).toEqual([
      { kind: 'spoken', speechId: 'a1', completed: false },
      { kind: 'spoken', speechId: 'a2', completed: false },
    ]);
  });

  it('a speech the voice process refuses, stops or fails is spoken(false)', async () => {
    const { voice, pipeline, events, warnings } = await started();
    voice.failures.add('speak');
    pipeline.send({ kind: 'speak', speechId: 'f1', text: 'x', voice: 'pm_alex' });
    await settle();
    voice.failures.clear();
    pipeline.send({ kind: 'speak', speechId: 'f2', text: 'y', voice: 'pm_alex' });
    pipeline.send({ kind: 'speak', speechId: 'f3', text: 'z', voice: 'pm_alex' });
    voice.emit({ name: 'speak.finished', at: 1, data: { id: 'f2', reason: 'stopped' } });
    voice.emit({ name: 'speak.finished', at: 1, data: { id: 'f3', reason: 'done' } });
    voice.emit({
      name: 'error',
      at: 1,
      data: { code: 'speech.failed', message: 'x', speechId: 'f3' },
    });
    voice.emit({
      name: 'error',
      at: 1,
      data: { code: 'speech.failed', message: 'x', speechId: 'unknown' },
    });
    expect(events).toEqual([
      { kind: 'spoken', speechId: 'f1', completed: false },
      { kind: 'spoken', speechId: 'f2', completed: false },
      { kind: 'spoken', speechId: 'f3', completed: false },
    ]);
    expect(warnings).toEqual(['speak: speak failed']);
  });

  it('duck lowers and restores the speech, and the volume is clamped and independent', async () => {
    const { helper, pipeline } = await started();
    pipeline.send({ kind: 'duck', ducked: true });
    await settle();
    expect(helper.last('play.duck')).toEqual({ level: DUCK_LEVEL });
    pipeline.send({ kind: 'duck', ducked: false });
    await settle();
    expect(helper.names().at(-1)).toBe('play.unduck');
    await pipeline.setSpeechVolume(1.4);
    expect(helper.last('play.setVolume')).toEqual({ volume: 1 });
    await pipeline.setSpeechVolume(-1);
    expect(helper.last('play.setVolume')).toEqual({ volume: 0 });
  });
});

describe('levels, the microphone holder and the hotkey', () => {
  it('levels pass through, and the other microphone holder is announced once per change', async () => {
    const { helper, events } = await started();
    helper.emit('levels', { input: 0.2, output: 0.1, inputDbfs: -14, outputDbfs: -20 });
    helper.emit('mic.usersChanged', {
      processes: [{ pid: 9, bundleId: 'com.google.Chrome', executable: null }],
    });
    helper.emit('mic.usersChanged', {
      processes: [{ pid: 9, bundleId: 'com.google.Chrome', executable: '/x' }],
    });
    helper.emit('mic.usersChanged', { processes: [] });
    expect(events).toEqual([
      { kind: 'levels', input: 0.2, output: 0.1 },
      { kind: 'microphone_taken', by: 'com.google.Chrome' },
      { kind: 'microphone_released' },
    ]);
  });

  it('the spectrum passes through with the levels, and a helper without it sends only the levels', async () => {
    const { helper, events } = await started();
    const inputBands = Array.from({ length: 24 }, (_, band) => band / 24);
    const outputBands = Array.from({ length: 24 }, () => 0);
    helper.emit('levels', {
      input: 0.2,
      output: 0,
      inputDbfs: -14,
      outputDbfs: -120,
      inputBands,
      outputBands,
    });
    helper.emit('levels', { input: 0.1, output: 0, inputDbfs: -20, outputDbfs: -120 });
    expect(events).toEqual([
      { kind: 'levels', input: 0.2, output: 0, inputBands, outputBands },
      { kind: 'levels', input: 0.1, output: 0 },
    ]);
  });

  it('holding the hotkey records a push-to-talk utterance and releasing it closes it', async () => {
    const { helper, voice, pipeline, events, clock } = await started();
    helper.emit('hotkey.pressed', { hotkey: { key: 'f19', modifiers: ['control'] } });
    await settle();
    expect(events).toEqual([
      { kind: 'push_to_talk', pressed: true },
      { kind: 'capture_flowing', flowing: true },
    ]);
    expect(voice.last('ptt.open')).toEqual({ glossary: ['loja'], mode: 'hold' });
    expect(helper.names()).toContain('capture.start');
    clock.advance(TAP_MS + 1);
    helper.emit('hotkey.released', { hotkey: null });
    await settle();
    expect(events.slice(-2)).toEqual([
      { kind: 'push_to_talk', pressed: false },
      { kind: 'capture_flowing', flowing: false },
    ]);
    expect(voice.names().at(-1)).toBe('ptt.close');
    expect(helper.names().at(-1)).toBe('capture.stop');
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  it('a short press becomes a tap the voice process ends by itself, then a continuation tap', async () => {
    const { helper, voice, pipeline } = await started();
    helper.emit('hotkey.pressed', { hotkey: null });
    helper.emit('hotkey.released', { hotkey: null });
    await settle();
    expect(pushToTalkCommands(voice).slice(-3)).toEqual(['ptt.open', 'ptt.cancel', 'ptt.open']);
    expect(voice.last('ptt.open')).toEqual({
      glossary: ['loja'],
      mode: 'tap',
      timeoutSeconds: TAP_TIMEOUT_SECONDS,
    });
    expect(pipeline.diagnostics().pushToTalk).toBe('tap');
    voice.emit({ name: 'speech.ended', at: 1, data: { audioStartAt: 1, audioEndAt: 2 } });
    expect(pipeline.diagnostics().pushToTalk).toBe('tap');
    voice.emit({ name: 'ptt.closed', at: 2, data: { id: 'p1', reason: 'speechEnded' } });
    await settle();
    expect(pipeline.diagnostics().pushToTalk).toBe('tap');
    expect(voice.last('ptt.open')).toMatchObject({
      mode: 'tap',
      timeoutSeconds: CONTINUE_WINDOW_MS / 1000,
      continuation: true,
    });
    voice.emit({ name: 'ptt.closed', at: 3, data: { id: 'c1', reason: 'timeout' } });
    await settle();
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
    expect(helper.names().at(-1)).toBe('capture.stop');
    voice.emit({ name: 'ptt.closed', at: 4, data: { id: 'c1', reason: 'timeout' } });
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  it('pressing again during a tap cancels it and opens a new hold; releasing twice does nothing', async () => {
    const { helper, voice, clock } = await started();
    helper.emit('hotkey.pressed', { hotkey: null });
    helper.emit('hotkey.released', { hotkey: null });
    helper.emit('hotkey.pressed', { hotkey: null });
    await settle();
    expect(pushToTalkCommands(voice).slice(-2)).toEqual(['ptt.cancel', 'ptt.open']);
    expect(voice.last('ptt.open')?.mode).toBe('hold');
    clock.advance(TAP_MS + 1);
    helper.emit('hotkey.released', { hotkey: null });
    helper.emit('hotkey.released', { hotkey: null });
    await settle();
    expect(voice.names().filter((name) => name === 'ptt.close')).toHaveLength(1);
  });

  it('the runtime talk command drives the same push-to-talk without echoing the key', async () => {
    const { voice, pipeline, events, clock } = await started();
    pipeline.talk('press');
    clock.advance(TAP_MS + 1);
    pipeline.talk('release');
    await settle();
    expect(voice.names().slice(-2)).toEqual(['ptt.open', 'ptt.close']);
    pipeline.talk('tap');
    await settle();
    expect(voice.last('ptt.open')?.mode).toBe('tap');
    pipeline.talk('tap');
    await settle();
    expect(voice.names().at(-1)).toBe('ptt.close');
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
    pipeline.send({ kind: 'mute', muted: true });
    pipeline.talk('tap');
    pipeline.talk('press');
    pipeline.talk('release');
    await settle();
    expect(voice.names().at(-1)).toBe('ptt.close');
    expect(events.filter((event) => event.kind === 'push_to_talk')).toEqual([]);
  });

  it('a muted pipeline only reports the key; closing the microphone or muting cancels a push-to-talk', async () => {
    const { helper, voice, pipeline, events } = await started();
    pipeline.send({ kind: 'mute', muted: true });
    helper.emit('hotkey.pressed', { hotkey: null });
    await settle();
    expect(events).toEqual([{ kind: 'push_to_talk', pressed: true }]);
    expect(voice.names()).not.toContain('ptt.open');
    pipeline.send({ kind: 'mute', muted: false });
    helper.emit('hotkey.pressed', { hotkey: null });
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    expect(voice.names().at(-1)).toBe('ptt.cancel');
    helper.emit('hotkey.pressed', { hotkey: null });
    pipeline.send({ kind: 'mute', muted: true });
    await settle();
    expect(voice.names().filter((name) => name === 'ptt.cancel')).toHaveLength(2);
  });
});

describe('a capture the voice process drops', () => {
  it('reaches the port with its reason', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'utterance.dropped', at: 1, data: { id: 'u', reason: 'wake_only' } });
    await settle();
    expect(events).toContainEqual({ kind: 'utterance_dropped', reason: 'wake_only' });
  });

  it('writes its reason, its text and its speech evidence to the service log', async () => {
    const { voice, infos } = await started();
    voice.emit({
      name: 'utterance.dropped',
      at: 1,
      data: {
        id: 'u',
        reason: 'faintSpeech',
        source: 'pushToTalk',
        rawText: 'Obrigado.',
        evidence: FAINT_EVIDENCE,
      },
    });
    await settle();
    expect(infos).toContain(
      'voice dropped (faintSpeech, pushToTalk): "Obrigado.", voiced 12 frames, speech 0.56, ' +
        'level -42.3 dBFS, floor -47.5 dBFS, snr 5.2 dB',
    );
  });
});

describe('a capture the voice process delivers', () => {
  it('writes its length and its speech evidence to the service log, never its text', async () => {
    const { voice, infos } = await started();
    voice.emit({
      name: 'utterance',
      at: 1,
      data: {
        id: 'u',
        text: 'Pode seguir.',
        source: 'pushToTalk',
        audioStartAt: 1,
        audioEndAt: 2,
        overlappedOwnSpeech: false,
        evidence: FAINT_EVIDENCE,
      },
    });
    await settle();
    const heard = infos.filter((line) => line.startsWith('voice heard'));
    expect(heard).toEqual([
      'voice heard (pushToTalk): 12 characters, voiced 12 frames, speech 0.56, ' +
        'level -42.3 dBFS, floor -47.5 dBFS, snr 5.2 dB',
    ]);
  });
});

describe('the talk and volume commands of the port', () => {
  const finished = (speech: string) => ({
    speech,
    playedMs: 900,
    outputEndUptimeNs: 30,
    audibleUntilUptimeNs: 40,
    outputLatencyNs: 0,
    clock: 'offlineRender' as const,
  });
  const utterance = (source: 'wake' | 'followUp' | 'pushToTalk', text: string) => ({
    name: 'utterance' as const,
    at: 4_000,
    data: {
      id: 'u1',
      text,
      source,
      audioStartAt: 3_000,
      audioEndAt: 4_000,
      overlappedOwnSpeech: false,
    },
  });
  const opens = (voice: FakeVoice) =>
    voice.sent.filter(
      (each) =>
        each.name === 'ptt.open' && each.params?.timeoutSeconds !== CONTINUE_WINDOW_MS / 1000,
    ).length;
  const continuations = (voice: FakeVoice) =>
    voice.sent.filter(
      (each) =>
        each.name === 'ptt.open' && each.params?.timeoutSeconds === CONTINUE_WINDOW_MS / 1000,
    ).length;

  it('a follow-up listens as a tap for its seconds once the echo of the answer has passed, and null cancels it', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    await settle();
    expect(opens(voice)).toBe(0);
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'tap', timeoutSeconds: 29.6 });
    pipeline.send({ kind: 'follow_up', seconds: null });
    await settle();
    expect(voice.names().at(-1)).toBe('ptt.cancel');
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  const hangUp = { kind: 'follow_up', seconds: null, keepCapturedSpeech: true } as const;
  const personStartsSpeaking = (voice: FakeVoice) => {
    voice.emit({
      name: 'speech.started',
      at: 5_000,
      data: { audioAt: 5_000, overAssistant: false },
    });
  };
  const listenInTheCall = async (
    voice: FakeVoice,
    pipeline: Awaited<ReturnType<typeof started>>['pipeline'],
    clock: Awaited<ReturnType<typeof started>>['clock'],
  ) => {
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'tap' });
  };

  it('hanging up while the person speaks closes the tap so the speech is transcribed, and listens to nothing after', async () => {
    const { voice, helper, pipeline, clock, events } = await started();
    await listenInTheCall(voice, pipeline, clock);
    personStartsSpeaking(voice);
    pipeline.send(hangUp);
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    expect(voice.names()).toContain('ptt.close');
    expect(voice.names()).not.toContain('ptt.cancel');
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
    expect(helper.names().at(-1)).toBe('capture.stop');
    const capturesBefore = helper.names().filter((name) => name === 'capture.start').length;
    voice.emit(utterance('pushToTalk', 'abre o painel'));
    clock.advance(LONGEST_TEXT_WAIT_MS);
    await settle();
    expect(events.filter((event) => event.kind === 'utterance')).toHaveLength(1);
    expect(continuations(voice)).toBe(0);
    expect(helper.names().filter((name) => name === 'capture.start')).toHaveLength(capturesBefore);
  });

  it('hanging up a silent tap cancels it, and a hang-up that keeps nothing cancels even a spoken one', async () => {
    const first = await started();
    await listenInTheCall(first.voice, first.pipeline, first.clock);
    first.pipeline.send(hangUp);
    await settle();
    expect(first.voice.names().at(-1)).toBe('ptt.cancel');
    const second = await started();
    await listenInTheCall(second.voice, second.pipeline, second.clock);
    personStartsSpeaking(second.voice);
    second.pipeline.send({ kind: 'follow_up', seconds: null });
    await settle();
    expect(second.voice.names()).toContain('ptt.cancel');
    expect(second.voice.names()).not.toContain('ptt.close');
  });

  it('a request still being transcribed at the hang-up arrives, and its continuation stays closed', async () => {
    const { voice, pipeline, clock, events } = await started();
    await listenInTheCall(voice, pipeline, clock);
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 'p1', reason: 'speechEnded' } });
    await settle();
    expect(continuations(voice)).toBe(1);
    pipeline.send(hangUp);
    await settle();
    expect(voice.names().at(-1)).toBe('ptt.cancel');
    voice.emit(utterance('pushToTalk', 'manda o relatório'));
    await settle();
    expect(events.filter((event) => event.kind === 'utterance')).toHaveLength(1);
    expect(continuations(voice)).toBe(1);
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  it('a tap on the call while the person speaks over the thinking turn closes the listening tap so that speech is transcribed and delivered', async () => {
    const { voice, helper, pipeline, clock, events } = await started();
    await listenInTheCall(voice, pipeline, clock);
    personStartsSpeaking(voice);
    pipeline.send({ kind: 'talk', action: 'press' });
    pipeline.send({ kind: 'cancel_hold' });
    pipeline.send(hangUp);
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    expect(pushToTalkCommands(voice)).toEqual(['ptt.open', 'ptt.close', 'ptt.open', 'ptt.cancel']);
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
    const capturesBefore = helper.names().filter((name) => name === 'capture.start').length;
    voice.emit(utterance('pushToTalk', 'olha a carinha que eu fiz'));
    clock.advance(LONGEST_TEXT_WAIT_MS);
    await settle();
    expect(events.filter((event) => event.kind === 'utterance')).toHaveLength(1);
    expect(continuations(voice)).toBe(0);
    expect(helper.names().filter((name) => name === 'capture.start')).toHaveLength(capturesBefore);
  });

  it('a press while the listening tap hears nobody drops that tap before the hold', async () => {
    const { voice, pipeline, clock } = await started();
    await listenInTheCall(voice, pipeline, clock);
    pipeline.send({ kind: 'talk', action: 'press' });
    await settle();
    expect(pushToTalkCommands(voice)).toEqual(['ptt.open', 'ptt.cancel', 'ptt.open']);
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'hold' });
  });

  it('after a hang-up, a wake phrase with its request in one breath still opens its continuation', async () => {
    const { voice, pipeline, clock } = await started();
    await listenInTheCall(voice, pipeline, clock);
    pipeline.send(hangUp);
    await settle();
    voice.emit({
      name: 'wake',
      at: 6_000,
      data: { phrase: 'ei Vega', audioEndAt: 6_000, utteranceId: 'u2' },
    });
    await settle();
    expect(continuations(voice)).toBe(1);
  });

  it('the window opened at the call waits for the answer, and restarts when the answer ends', async () => {
    const { voice, helper, pipeline, clock } = await started();
    voice.emit({ name: 'wake', at: 1_000, data: { phrase: 'ei Vega' } });
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(0);
    voice.emit(utterance('wake', 'abre o loop'));
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'Certo.', voice: 'pm_alex' });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(0);
    helper.emit('play.finished', finished('a1'));
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'tap', timeoutSeconds: 29.6 });
    clock.advance(10_000);
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(1);
    expect(voice.names().filter((name) => name === 'ptt.cancel')).toHaveLength(1);
    clock.advance(19_000);
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 'p1', reason: 'timeout' } });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(2);
    expect(voice.last('ptt.open')).toMatchObject({ timeoutSeconds: 10.2 });
  });

  it('a call said alone opens the window once the voice process stops waiting for the request', async () => {
    const { voice, pipeline, clock } = await started();
    voice.emit({ name: 'wake', at: 1_000, data: { phrase: 'ei Vega' } });
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(WAKE_REQUEST_WAIT_MS - 1);
    await settle();
    expect(opens(voice)).toBe(0);
    clock.advance(1);
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(1);
  });

  it('a follow-up that ended on a timeout or on noise listens again for the time left, and a request ends it', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    clock.advance(5_000);
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 'p1', reason: 'timeout' } });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(2);
    expect(voice.last('ptt.open')).toMatchObject({ timeoutSeconds: 24.2 });
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 'p2', reason: 'speechEnded' } });
    voice.emit(utterance('pushToTalk', ' '));
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(3);
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 'p3', reason: 'speechEnded' } });
    voice.emit(utterance('pushToTalk', 'pausa o loop'));
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(3);
  });

  it('a delivered request opens a tap for its continuation while the answer is thought', async () => {
    const { voice, pipeline } = await started();
    voice.emit(utterance('wake', 'abre o loop'));
    await settle();
    expect(continuations(voice)).toBe(1);
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'tap', timeoutSeconds: 4 });
    expect(pipeline.diagnostics().pushToTalk).toBe('tap');
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'Certo.', voice: 'pm_alex' });
    await settle();
    expect(voice.names().slice(-2)).toEqual(['ptt.cancel', 'speak']);
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  it('a follow-up tap open while the turn is thought gives way to the spoken answer and listens again when it ends', async () => {
    const { voice, helper, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(1);
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'Certo.', voice: 'pm_alex' });
    await settle();
    expect(voice.names().slice(-2)).toEqual(['ptt.cancel', 'speak']);
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
    helper.emit('play.finished', finished('a1'));
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(2);
  });

  it('a follow-up tap the person is already speaking in is not cut by the answer', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    voice.emit({
      name: 'speech.started',
      at: 5_000,
      data: { audioAt: 5_000, overAssistant: false },
    });
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'Certo.', voice: 'pm_alex' });
    await settle();
    expect(voice.names()).not.toContain('ptt.cancel');
    expect(pipeline.diagnostics().pushToTalk).toBe('tap');
  });

  it('a continuation the person is already speaking in is not cut by the answer', async () => {
    const { voice, pipeline, events } = await started();
    voice.emit(utterance('wake', 'abre o loop'));
    voice.emit({
      name: 'speech.started',
      at: 5_000,
      data: { audioAt: 5_000, overAssistant: false },
    });
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'Certo.', voice: 'pm_alex' });
    await settle();
    expect(voice.names()).not.toContain('ptt.cancel');
    expect(events.filter((event) => event.kind === 'speech_started')).toEqual([
      { kind: 'speech_started', at: new Date(5_000).toISOString(), overlapsAssistant: false },
    ]);
  });

  it('a request the person ended by releasing the key opens no continuation', async () => {
    const { voice, helper, clock } = await started();
    helper.emit('hotkey.pressed', { hotkey: null });
    clock.advance(TAP_MS + 1);
    helper.emit('hotkey.released', { hotkey: null });
    await settle();
    voice.emit(utterance('pushToTalk', 'pausa o loop'));
    await settle();
    expect(continuations(voice)).toBe(0);
    voice.emit(utterance('wake', 'abre o loop'));
    await settle();
    expect(continuations(voice)).toBe(1);
  });

  it('a continuation that hears nothing hands over to the conversation window', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    voice.emit(utterance('followUp', 'abre o loop'));
    await settle();
    expect(continuations(voice)).toBe(1);
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(0);
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 'c1', reason: 'timeout' } });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(1);
  });

  it('a follow-up asked to end quickly carries its silence to the tap, and only then', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 30, endOfSpeechMs: 400 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'tap', endOfSpeechMs: 400 });
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 'q1', reason: 'timeout' } });
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(voice.last('ptt.open')).not.toHaveProperty('endOfSpeechMs');
  });

  it('a new speech that starts before the request is transcribed reaches the port right after the request', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 't1', reason: 'speechEnded' } });
    await settle();
    expect(continuations(voice)).toBe(1);
    voice.emit({ name: 'speech.started', at: 2, data: { audioAt: 6_000, overAssistant: false } });
    expect(events.filter((event) => event.kind === 'speech_started')).toEqual([]);
    voice.emit(utterance('pushToTalk', 'abre o relatório'));
    expect(events.map((event) => event.kind).slice(-2)).toEqual(['utterance', 'speech_started']);
  });

  it('a speech that starts and ends before the request is transcribed reaches the port in order, start before end', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 't1', reason: 'speechEnded' } });
    await settle();
    voice.emit({ name: 'speech.started', at: 2, data: { audioAt: 6_000, overAssistant: false } });
    voice.emit({
      name: 'speech.ended',
      at: 3,
      data: { audioStartAt: 6_000, audioEndAt: 6_120 },
    });
    expect(events.filter((event) => event.kind.startsWith('speech_'))).toEqual([]);
    voice.emit(utterance('pushToTalk', 'abre o relatório'));
    expect(events.map((event) => event.kind).slice(-3)).toEqual([
      'utterance',
      'speech_started',
      'speech_ended',
    ]);
  });

  it('a second speech before the request is transcribed replaces the first, so the port gets one start and its own end', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 't1', reason: 'speechEnded' } });
    await settle();
    voice.emit({ name: 'speech.started', at: 2, data: { audioAt: 6_000, overAssistant: false } });
    voice.emit({ name: 'speech.ended', at: 3, data: { audioStartAt: 6_000, audioEndAt: 6_120 } });
    voice.emit({ name: 'speech.started', at: 4, data: { audioAt: 7_000, overAssistant: false } });
    voice.emit(utterance('pushToTalk', 'abre o relatório'));
    expect(events.filter((event) => event.kind.startsWith('speech_'))).toEqual([
      { kind: 'speech_started', at: new Date(7_000).toISOString(), overlapsAssistant: false },
    ]);
  });

  it('a held speech start goes out anyway when the text never comes', async () => {
    const { voice, events, clock } = await started();
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 't1', reason: 'speechEnded' } });
    voice.emit({ name: 'speech.started', at: 2, data: { audioAt: 6_000, overAssistant: false } });
    clock.advance(LONGEST_TEXT_WAIT_MS);
    expect(events.filter((event) => event.kind === 'speech_started')).toHaveLength(1);
  });

  it('a voice over the assistant is never held', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 't1', reason: 'speechEnded' } });
    voice.emit({ name: 'speech.overAssistant', at: 2, data: { speechId: 's1', audioAt: 6_000 } });
    expect(events.filter((event) => event.kind === 'speech_started')).toHaveLength(1);
  });

  it('a request that was only noise leaves no continuation open', async () => {
    const { voice, pipeline } = await started();
    voice.emit({ name: 'ptt.closed', at: 1, data: { id: 't1', reason: 'speechEnded' } });
    await settle();
    expect(pipeline.diagnostics().pushToTalk).toBe('tap');
    voice.emit({ name: 'utterance.dropped', at: 2, data: { id: 't1', reason: 'notSpeech' } });
    await settle();
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  it('a talk held while the follow-up waits for the echo is never replaced by a tap', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    pipeline.send({ kind: 'talk', action: 'press' });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(pipeline.diagnostics().pushToTalk).toBe('hold');
    expect(voice.names().filter((name) => name === 'ptt.open')).toHaveLength(1);
    clock.advance(TAP_MS + 1);
    pipeline.send({ kind: 'talk', action: 'release' });
    await settle();
    expect(voice.names().at(-1)).toBe('ptt.close');
  });

  it('a hold the runtime turned into a call tap is dropped, never closed as a phrase, and the call window opens', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'talk', action: 'press' });
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    pipeline.send({ kind: 'cancel_hold' });
    await settle();
    expect(voice.names()).not.toContain('ptt.close');
    expect(voice.names().at(-1)).toBe('ptt.cancel');
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'tap', timeoutSeconds: 29.6 });
  });

  it('dropping a hold with no call window open leaves the push-to-talk closed', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'talk', action: 'press' });
    pipeline.send({ kind: 'cancel_hold' });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(1);
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  it('a follow-up with less than a second left, while muted, or during a held talk opens nothing', async () => {
    const { voice, pipeline, clock } = await started();
    pipeline.send({ kind: 'follow_up', seconds: 0.5 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(0);
    pipeline.send({ kind: 'talk', action: 'press' });
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(1);
    expect(voice.last('ptt.open')).toMatchObject({ mode: 'hold' });
    pipeline.send({ kind: 'mute', muted: true });
    pipeline.send({ kind: 'follow_up', seconds: 30 });
    clock.advance(ECHO_TAIL_MS);
    await settle();
    expect(opens(voice)).toBe(1);
  });

  it('the tone of falling asleep plays on the helper, never over a speech', async () => {
    const { helper, pipeline } = await started();
    pipeline.send({ kind: 'tone', tone: 'asleep' });
    await settle();
    expect(helper.last('play.tone')).toEqual({ tone: 'asleep' });
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'Certo.', voice: 'pm_alex' });
    pipeline.send({ kind: 'tone', tone: 'asleep' });
    await settle();
    expect(helper.names().filter((name) => name === 'play.tone')).toHaveLength(1);
  });

  it('the talk command of the port is the talk of the pipeline', async () => {
    const { voice, pipeline, events, clock } = await started();
    pipeline.send({ kind: 'talk', action: 'press' });
    clock.advance(TAP_MS + 1);
    pipeline.send({ kind: 'talk', action: 'release' });
    await settle();
    expect(voice.names().slice(-2)).toEqual(['ptt.open', 'ptt.close']);
    pipeline.send({ kind: 'talk', action: 'tap' });
    await settle();
    expect(voice.last('ptt.open')?.mode).toBe('tap');
    expect(events.filter((event) => event.kind === 'push_to_talk')).toEqual([]);
  });

  it('the volume command sets the speech volume of the helper', async () => {
    const { helper, pipeline } = await started();
    pipeline.send({ kind: 'volume', volume: 0.4 });
    await settle();
    expect(helper.last('play.setVolume')).toEqual({ volume: 0.4 });
  });
});

describe('a process that restarts', () => {
  it('a helper that goes away cuts the pending speeches and gets its state back when it returns', async () => {
    const { helper, voice, pipeline, events } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    pipeline.send({ kind: 'duck', ducked: true });
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'x', voice: 'pm_alex' });
    await settle();
    helper.connectionChanged('reconnecting');
    expect(events).toEqual([
      { kind: 'capture_flowing', flowing: true },
      { kind: 'capture_flowing', flowing: false },
      { kind: 'spoken', speechId: 'a1', completed: false },
    ]);
    helper.sent.length = 0;
    helper.connectionChanged('connected');
    await settle();
    expect(helper.names()).toEqual([
      'helper.hello',
      'hotkey.set',
      'play.setVolume',
      'play.duck',
      'capture.setVoiceProcessing',
      'audio.setPreferredDevices',
    ]);
    voice.emit({ name: 'audio.capture', at: 1, data: { connected: true } });
    await settle();
    expect(helper.names().at(-1)).toBe('capture.start');
  });

  it('a voice process that comes back is configured again and its push-to-talk is forgotten', async () => {
    const { helper, voice, pipeline, events } = await started();
    pipeline.send({ kind: 'wake_by_voice', enabled: true, phrases: ['ei Vega'] });
    pipeline.send({ kind: 'speak', speechId: 'a1', text: 'x', voice: 'pm_alex' });
    helper.emit('hotkey.pressed', { hotkey: null });
    await settle();
    voice.connectionChanged('reconnecting');
    expect(events.at(-1)).toEqual({ kind: 'spoken', speechId: 'a1', completed: false });
    expect(pipeline.diagnostics().voiceCaptureConnected).toBe(false);
    voice.sent.length = 0;
    voice.connectionChanged('connected');
    await settle();
    expect(voice.names()).toEqual(['voice.hello', 'configure', 'wake.set']);
    expect(voice.last('wake.set')).toEqual({ enabled: true });
    expect(pipeline.diagnostics().pushToTalk).toBe('none');
  });

  it('dispose drops every subscription', async () => {
    const { helper, pipeline, events } = await started();
    pipeline.dispose();
    expect(helper.listenerCount()).toBe(0);
    helper.emit('levels', { input: 1, output: 1, inputDbfs: 0, outputDbfs: 0 });
    expect(events).toEqual([]);
  });
});

describe('failures and listeners', () => {
  it('a helper or voice command that fails is logged and the pipeline goes on', async () => {
    const { helper, voice, pipeline, warnings } = await started();
    helper.failures.set('play.duck', { code: 'internal', message: 'helper broke' });
    voice.failures.add('wake.set');
    pipeline.send({ kind: 'duck', ducked: true });
    pipeline.send({ kind: 'wake_by_voice', enabled: true, phrases: ['ei Vega'] });
    await settle();
    expect(warnings).toEqual(['play.duck: helper broke', 'wake.set: wake.set failed']);
  });

  it('a listener that leaves gets no more events', async () => {
    const { helper, pipeline } = await started();
    const seen: string[] = [];
    const leave = pipeline.listen((event) => seen.push(event.kind));
    helper.emit('levels', { input: 0, output: 0, inputDbfs: -120, outputDbfs: -120 });
    leave();
    helper.emit('levels', { input: 0, output: 0, inputDbfs: -120, outputDbfs: -120 });
    expect(seen).toEqual(['levels']);
  });

  it('the capture counts as running until the helper confirmed it stopped', async () => {
    const { pipeline } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    pipeline.send({ kind: 'close_microphone' });
    expect(pipeline.diagnostics().capturing).toBe(true);
    await settle();
    expect(pipeline.diagnostics().capturing).toBe(false);
  });
});

describe('the window', () => {
  it('shows, hides, makes interactive and replaces the menu through the helper', async () => {
    const { helper, pipeline } = await started();
    await pipeline.showWindow({
      url: 'http://127.0.0.1:4317/assistant?surface=widget',
      token: 'tk',
    });
    expect(helper.last('window.show')).toEqual({
      url: 'http://127.0.0.1:4317/assistant?surface=widget',
      token: 'tk',
    });
    await pipeline.showWindow({ url: 'http://x/assistant', token: 'tk', mode: 'window' });
    expect(helper.last('window.show')?.mode).toBe('window');
    await pipeline.setWindowInteractive(true);
    expect(helper.last('window.setInteractive')).toEqual({ interactive: true });
    await pipeline.setWindowMenu([{ id: 'ask.later', label: 'Perguntar depois' }]);
    expect(helper.last('window.setMenu')).toEqual({
      items: [{ id: 'ask.later', label: 'Perguntar depois' }],
    });
    await pipeline.hideWindow();
    expect(helper.names().at(-1)).toBe('window.hide');
    await pipeline.moveWindowToPerson();
    expect(helper.names().at(-1)).toBe('window.followPerson');
  });

  it('window events reach the window listeners and stop when they leave', async () => {
    const { helper, pipeline } = await started();
    const seen: string[] = [];
    const leave = pipeline.listenWindow((event) =>
      seen.push(event.kind === 'menu_selected' ? event.id : event.kind),
    );
    const state = {
      visible: true,
      onScreen: true,
      seen: true,
      mode: 'widget' as const,
      frame: { x: 0, y: 0, width: 360, height: 140 },
      interactive: false,
      alwaysOnTop: true,
      fullScreen: false,
      url: null,
      offscreen: true,
      menu: [],
    };
    helper.emit('window.changed', state);
    helper.emit('window.menuSelected', { id: 'ask.later' });
    helper.emit('window.loaded', { url: 'http://x/' });
    leave();
    helper.emit('window.loaded', { url: 'http://x/' });
    expect(seen).toEqual(['changed', 'ask.later', 'loaded']);
  });
});

describe('never silently deaf', () => {
  const sound = { input: 0.002, output: 0, inputDbfs: -54, outputDbfs: -120 };
  const silence = { input: 0, output: 0, inputDbfs: -120, outputDbfs: -120 };

  it('the microphone is live only once sound arrives, and goes off when nobody wants it', async () => {
    const { helper, pipeline } = await started();
    const states: string[] = [];
    pipeline.listenHealth((event) => states.push(`${event.kind}:${event.state}`));
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(pipeline.health().microphone).toBe('starting');
    helper.emit('levels', sound);
    expect(pipeline.health().microphone).toBe('live');
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    expect(states).toEqual(['microphone:starting', 'microphone:live', 'microphone:off']);
  });

  it('a failed start is retried with a growing delay until it works', async () => {
    const { helper, pipeline, clock } = await started();
    helper.failures.set('capture.start', {
      code: 'capture.failed',
      message: 'the output unit did not initialize',
    });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: 'the output unit did not initialize',
    });
    const starts = () => helper.names().filter((name) => name === 'capture.start').length;
    expect(starts()).toBe(1);
    clock.advance(CAPTURE_RETRY_DELAYS_MS[0] ?? 0);
    await settle();
    expect(starts()).toBe(2);
    clock.advance((CAPTURE_RETRY_DELAYS_MS[1] ?? 0) - 1);
    await settle();
    expect(starts()).toBe(2);
    helper.failures.delete('capture.start');
    clock.advance(1);
    await settle();
    expect(starts()).toBe(3);
    helper.emit('levels', sound);
    expect(pipeline.health().microphone).toBe('live');
  });

  it('a person action with the permission never asked shows the macOS dialog once, waits, and captures when granted', async () => {
    const { helper, pipeline, clock } = await started();
    const events = collect(pipeline.listen);
    helper.microphonePermission = 'notDetermined';
    helper.failures.set('capture.start', { code: 'permission.missing', message: 'missing' });
    pipeline.send({ kind: 'ask_microphone' });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.names().filter((name) => name === 'permissions.request')).toHaveLength(1);
    expect(helper.sent.find((each) => each.name === 'permissions.request')?.params).toEqual({
      which: 'microphone',
    });
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: MICROPHONE_ASKING_REASON,
    });
    expect(events.filter((event) => event.kind === 'microphone_health').at(-1)).toEqual({
      kind: 'microphone_health',
      delivering: false,
      problem: 'permission_pending',
    });
    for (let poll = 0; poll < 4; poll += 1) {
      clock.advance(PERMISSION_ANSWER_POLL_MS);
      await settle();
    }
    expect(helper.names().filter((name) => name === 'capture.start')).toHaveLength(1);
    helper.microphonePermission = 'granted';
    helper.failures.delete('capture.start');
    clock.advance(PERMISSION_ANSWER_POLL_MS);
    await settle();
    await settle();
    expect(helper.names().filter((name) => name === 'capture.start')).toHaveLength(2);
    expect(helper.names().filter((name) => name === 'permissions.request')).toHaveLength(1);
  });

  it('a dialog nobody answers ends without asking again until the next action', async () => {
    const { helper, pipeline, clock } = await started();
    helper.microphonePermission = 'notDetermined';
    helper.failures.set('capture.start', { code: 'permission.missing', message: 'missing' });
    pipeline.send({ kind: 'ask_microphone' });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    for (let waited = 0; waited <= PERMISSION_ANSWER_WAIT_MS; waited += PERMISSION_ANSWER_POLL_MS) {
      clock.advance(PERMISSION_ANSWER_POLL_MS);
      await settle();
    }
    expect(pipeline.health().microphoneReason).toBe(MICROPHONE_UNASKED_REASON);
    pipeline.send({ kind: 'close_microphone' });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.names().filter((name) => name === 'permissions.request')).toHaveLength(1);
    pipeline.send({ kind: 'ask_microphone' });
    await settle();
    expect(helper.names().filter((name) => name === 'permissions.request')).toHaveLength(2);
  });

  it('a denied permission never shows a dialog: it says denied, even after an action', async () => {
    const { helper, pipeline } = await started();
    helper.microphonePermission = 'denied';
    helper.failures.set('capture.start', { code: 'permission.missing', message: 'missing' });
    pipeline.send({ kind: 'ask_microphone' });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(helper.names()).not.toContain('permissions.request');
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: MICROPHONE_PERMISSION_REASON,
    });
  });

  it('a permission never asked is a state: opening the microphone with nobody acting never asks, and never tries again in a loop', async () => {
    const { helper, pipeline, clock } = await started();
    const events = collect(pipeline.listen);
    helper.microphonePermission = 'notDetermined';
    helper.failures.set('capture.start', {
      code: 'permission.missing',
      message: 'This command needs the microphone permission.',
    });
    const starts = () => helper.names().filter((name) => name === 'capture.start').length;
    await churnTheMicrophone(pipeline);
    expect(starts()).toBe(1);
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: MICROPHONE_UNASKED_REASON,
    });
    expect(events.filter((event) => event.kind === 'microphone_health')).toEqual([
      { kind: 'microphone_health', delivering: false, problem: 'permission_unasked' },
    ]);
    expect(helper.names()).not.toContain('permissions.request');
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    clock.advance(PERMISSION_RECHECK_MS);
    await settle();
    expect(helper.names().filter((name) => name === 'permissions.status')).toHaveLength(2);
    expect(starts()).toBe(1);
    helper.microphonePermission = 'granted';
    helper.failures.delete('capture.start');
    clock.advance(PERMISSION_RECHECK_MS);
    await settle();
    expect(pipeline.health().microphone).toBe('off');
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(starts()).toBe(2);
  });

  it('a failed start waits for its delay even when the microphone is closed and opened again', async () => {
    const { helper, pipeline, clock } = await started();
    helper.failures.set('capture.start', { code: 'capture.failed', message: 'busy' });
    const starts = () => helper.names().filter((name) => name === 'capture.start').length;
    await churnTheMicrophone(pipeline);
    expect(starts()).toBe(1);
    clock.advance(CAPTURE_RETRY_DELAYS_MS[0] ?? 0);
    await settle();
    expect(starts()).toBe(2);
  });

  it('a capture that delivers only digital silence is never live: it is stopped, reported and retried', async () => {
    const { helper, pipeline, clock } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    helper.emit('levels', silence);
    helper.emit('levels', { ...silence, input: 0.000001, inputDbfs: -115 });
    expect(pipeline.health().microphone).toBe('starting');
    clock.advance(FIRST_AUDIO_MS);
    await settle();
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: 'the microphone delivers only silence',
    });
    expect(helper.names().at(-1)).toBe('capture.stop');
  });

  it('the runtime hears that the microphone stopped delivering and that it came back', async () => {
    const { helper, pipeline, clock } = await started();
    const events = collect(pipeline.listen);
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    helper.emit('levels', silence);
    clock.advance(FIRST_AUDIO_MS);
    await settle();
    expect(events.filter((event) => event.kind === 'microphone_health')).toEqual([
      { kind: 'microphone_health', delivering: false, problem: 'silent' },
    ]);
    clock.advance(CAPTURE_RETRY_DELAYS_MS[0] ?? 0);
    await settle();
    helper.emit('levels', sound);
    expect(events.filter((event) => event.kind === 'microphone_health')).toEqual([
      { kind: 'microphone_health', delivering: false, problem: 'silent' },
      { kind: 'microphone_health', delivering: true },
    ]);
  });

  it('a live microphone that goes silent for five seconds is restarted', async () => {
    const { helper, pipeline, clock } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    helper.emit('levels', sound);
    helper.emit('levels', silence);
    clock.advance(SILENT_MICROPHONE_MS - 1);
    helper.emit('levels', silence);
    expect(pipeline.health().microphone).toBe('live');
    helper.emit('levels', sound);
    clock.advance(SILENT_MICROPHONE_MS);
    helper.emit('levels', silence);
    expect(pipeline.health().microphone).toBe('live');
    clock.advance(SILENT_MICROPHONE_MS);
    helper.emit('levels', silence);
    await settle();
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: 'the microphone went silent',
    });
    expect(helper.names().at(-1)).toBe('capture.stop');
    clock.advance(CAPTURE_RETRY_DELAYS_MS[0] ?? 0);
    await settle();
    expect(helper.names().at(-1)).toBe('capture.start');
  });

  it('levels while not capturing change nothing', async () => {
    const { helper, pipeline } = await started();
    helper.emit('levels', sound);
    expect(pipeline.health().microphone).toBe('off');
  });

  it('a capture that starts but sends no audio is stopped, reported and retried', async () => {
    const { helper, pipeline, clock } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    clock.advance(FIRST_AUDIO_MS);
    await settle();
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: 'the microphone started but no audio arrived',
    });
    expect(helper.names().at(-1)).toBe('capture.stop');
    clock.advance(CAPTURE_RETRY_DELAYS_MS[0] ?? 0);
    await settle();
    expect(helper.names().at(-1)).toBe('capture.start');
  });

  it('a voice process that never reads the capture is reported', async () => {
    const { pipeline, clock } = await started({ captureConnected: false });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(pipeline.health().microphone).toBe('starting');
    clock.advance(VOICE_CAPTURE_WAIT_MS);
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason: 'the voice process is not reading the capture',
    });
  });

  it('a capture source that ends says so', async () => {
    const { helper, pipeline } = await started();
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    helper.emit('levels', sound);
    helper.emit('capture.stopped', { reason: 'sourceEnded', heldByThisProcess: false });
    expect(pipeline.health()).toMatchObject({
      microphone: 'off',
      microphoneReason: 'the capture source ended',
    });
  });

  it('a speech that never reaches the output is reported, and one that does is live', async () => {
    const { helper, voice, pipeline, clock } = await started();
    const outputs: string[] = [];
    const leave = pipeline.listenHealth((event) => {
      if (event.kind === 'output') outputs.push(`${event.state}:${String(event.reason)}`);
    });
    voice.emit({ name: 'speak.started', at: 1, data: { id: 'a1' } });
    clock.advance(OUTPUT_START_MS);
    voice.emit({ name: 'speak.started', at: 2, data: { id: 'a2' } });
    voice.emit({ name: 'speak.started', at: 3, data: { id: 'a2' } });
    helper.emit('play.started', {
      speech: 'a2',
      sampleRate: 24_000,
      outputStartUptimeNs: 1,
      audibleFromUptimeNs: 1,
      outputLatencyNs: 0,
      clock: 'renderHostTime',
    });
    clock.advance(OUTPUT_START_MS);
    leave();
    expect(outputs).toEqual(['failed:the speech did not reach the output', 'live:null']);
    expect(pipeline.health().output).toBe('live');
    pipeline.dispose();
  });
});

describe('the voices of the voice process', () => {
  const ALEX = {
    id: 'pm_alex',
    label: 'Alex',
    language: 'pt-BR',
    accent: 'Brazilian',
    gender: 'male',
    grade: null,
    installed: true,
    sizeBytes: 523425,
  };
  const HEART = {
    ...ALEX,
    id: 'af_heart',
    label: 'Heart',
    language: 'en-US',
    accent: 'American',
    gender: 'female',
    grade: 'A',
    installed: false,
  };

  it('lists the voices the process reports', async () => {
    const { voice, pipeline } = await started();
    voice.results.set('voices.list', { voices: [ALEX, HEART] });
    expect(await pipeline.voices()).toEqual([ALEX, HEART]);
  });

  it('installs a voice when the process says it is installed', async () => {
    const { voice, pipeline } = await started();
    const installing = pipeline.installVoice('af_heart');
    await settle();
    expect(voice.last('voice.install')).toEqual({ id: 'af_heart' });
    voice.emit({ name: 'voice.installed', at: 1, data: { id: 'af_heart', sizeBytes: 523425 } });
    expect(await installing).toEqual({ installed: true, sizeBytes: 523425 });
  });

  it.each([
    ['a certificate the check refused', { tls: true, message: 'certificate verify failed' }, 'tls'],
    ['a file that did not match', { message: 'af_heart: sha256 abc != def' }, 'checksum'],
    ['a server that could not be reached', { message: 'Connection refused' }, 'network'],
    [
      'the reason the process names, over the words',
      { reason: 'checksum' as const, message: 'Connection refused' },
      'checksum',
    ],
    [
      'a named network failure, even with a checksum word',
      { reason: 'network' as const, message: 'sha256 server down' },
      'network',
    ],
  ])('a failed install says why: %s', async (_case, failure, reason) => {
    const { voice, pipeline } = await started();
    const installing = pipeline.installVoice('af_heart');
    await settle();
    voice.emit({
      name: 'error',
      at: 1,
      data: { code: 'voice.installFailed', voice: 'af_heart', ...failure },
    });
    expect(await installing).toEqual({ installed: false, reason });
  });

  it('a voice outside the catalogue is refused as unknown', async () => {
    const { voice, pipeline } = await started();
    voice.errors.set(
      'voice.install',
      new VoiceCommandError({
        command: 'voice.install',
        code: 'param.invalid',
        message: 'id must be a voice',
      }),
    );
    expect(await pipeline.installVoice('xx_nobody')).toEqual({
      installed: false,
      reason: 'unknown_voice',
    });
  });

  it('an install that never answers ends as a network refusal', async () => {
    const { pipeline, clock } = await started();
    const installing = pipeline.installVoice('af_heart');
    await settle();
    clock.advance(VOICE_INSTALL_WAIT_MS);
    expect(await installing).toEqual({ installed: false, reason: 'network' });
  });

  it('an install of another voice does not settle this one', async () => {
    const { voice, pipeline, clock } = await started();
    const installing = pipeline.installVoice('af_heart');
    await settle();
    voice.emit({ name: 'voice.installed', at: 1, data: { id: 'bf_emma', sizeBytes: 1 } });
    clock.advance(VOICE_INSTALL_WAIT_MS);
    expect(await installing).toEqual({ installed: false, reason: 'network' });
  });
});
