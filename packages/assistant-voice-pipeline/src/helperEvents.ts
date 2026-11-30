import { captureLevel, reconcileCapture, setMicrophone, setOutput } from './capture.ts';
import { holderOf } from './mapping.ts';
import { type AudioDevices, type PipelineContext, VOICE_PROCESSING } from './pipelineContext.ts';
import { DUCK_LEVEL, type WindowEvent } from './pipelineTypes.ts';
import { abandonSpeeches, finishSpeech, pressed, released } from './talk.ts';

interface PlaybackTiming {
  speech: string | null;
  from?: number | null;
  until?: number | null;
}

function relayTiming(context: PipelineContext, { speech, from, until }: PlaybackTiming): void {
  if (speech === null || (from == null && until == null)) return;
  const body: Record<string, unknown> = { speech };
  if (from != null) body.audibleFromUptimeNs = Math.round(from);
  if (until != null) body.audibleUntilUptimeNs = Math.round(until);
  void context.callVoice('playback.timing', body);
}

function describeDevice(device: AudioDevices['input']): string {
  return device === null ? 'none' : `${device.name} (${device.transport})`;
}

function audioDevicesChanged(context: PipelineContext, devices: AudioDevices): void {
  context.state.audioDevices = devices;
  context.options.logger.info?.(
    `audio devices: input ${describeDevice(devices.input)}, output ${describeDevice(devices.output)}`,
  );
}

export async function applyHelperState(context: PipelineContext): Promise<void> {
  const { state, options, callHelper } = context;
  const hello = await callHelper('helper.hello');
  if (hello !== undefined) {
    state.playbackSampleRate = hello.playbackSampleRates.includes(24_000) ? 24_000 : 16_000;
  }
  if (options.hotkey !== undefined) {
    await callHelper('hotkey.set', {
      key: options.hotkey.key,
      modifiers: options.hotkey.modifiers,
    });
  }
  await callHelper('play.setVolume', { volume: state.speechVolume });
  if (state.ducked) await callHelper('play.duck', { level: DUCK_LEVEL });
  await callHelper('capture.setVoiceProcessing', { voiceProcessing: VOICE_PROCESSING });
  const devices = await callHelper('audio.devices');
  if (devices !== undefined) audioDevicesChanged(context, devices);
}

function emitWindow({ windowListeners }: PipelineContext, event: WindowEvent): void {
  for (const listener of [...windowListeners]) listener(event);
}

function windowAndInputSubscriptions(context: PipelineContext): (() => void)[] {
  const { helper } = context.options;
  return [
    helper.on('window.changed', (state) => {
      emitWindow(context, { kind: 'changed', state });
    }),
    helper.on('window.menuSelected', (data) => {
      emitWindow(context, { kind: 'menu_selected', id: data.id });
    }),
    helper.on('window.loaded', (data) => {
      emitWindow(context, { kind: 'loaded', url: data.url });
    }),
    helper.on('levels', (data) => {
      context.emit({
        kind: 'levels',
        input: data.input,
        output: data.output,
        ...(data.inputBands === undefined ? {} : { inputBands: data.inputBands }),
        ...(data.outputBands === undefined ? {} : { outputBands: data.outputBands }),
      });
    }),
    helper.on('mic.usersChanged', (data) => {
      const next = holderOf(data.processes);
      if (next === context.state.holder) return;
      context.state.holder = next;
      context.emit(
        next === null ? { kind: 'microphone_released' } : { kind: 'microphone_taken', by: next },
      );
    }),
    helper.on('audio.devicesChanged', (devices) => {
      audioDevicesChanged(context, devices);
    }),
    helper.on('hotkey.pressed', () => {
      pressed(context);
    }),
    helper.on('hotkey.released', () => {
      released(context);
    }),
  ];
}

function helperConnectionChanged(context: PipelineContext, connected: boolean): void {
  const { state } = context;
  state.capturing = false;
  if (connected) {
    state.voiceCaptureConnected = false;
    void applyHelperState(context).then(() => reconcileCapture(context));
    return;
  }
  abandonSpeeches(context);
}

function captureAndPlaybackSubscriptions(context: PipelineContext): (() => void)[] {
  const { helper } = context.options;
  return [
    helper.on('levels', (data) => {
      captureLevel(context, data.inputDbfs);
    }),
    helper.on('play.started', (data) => {
      context.outputWatches.get(data.speech)?.();
      context.outputWatches.delete(data.speech);
      setOutput(context, { state: 'live' });
      relayTiming(context, { speech: data.speech, from: data.audibleFromUptimeNs, until: null });
    }),
    helper.on('play.finished', (data) => {
      relayTiming(context, { speech: data.speech, from: null, until: data.audibleUntilUptimeNs });
      finishSpeech(context, { speechId: data.speech, completed: true });
    }),
    helper.on('play.stopped', (data) => {
      relayTiming(context, { speech: data.speech, from: null, until: data.audibleUntilUptimeNs });
    }),
    helper.on('capture.stopped', (data) => {
      context.state.capturing = false;
      if (data.reason === 'sourceEnded') {
        setMicrophone(context, { state: 'off', reason: 'the capture source ended' });
      }
    }),
    helper.onConnectionChange((connection) => {
      helperConnectionChanged(context, connection === 'connected');
    }),
  ];
}

export function subscribeHelper(context: PipelineContext): void {
  context.subscriptions.push(
    ...windowAndInputSubscriptions(context),
    ...captureAndPlaybackSubscriptions(context),
  );
}
