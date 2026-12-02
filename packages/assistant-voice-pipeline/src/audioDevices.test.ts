import type { AssistantAudioDevices } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createPipelineCore, type PipelineLogger, type PipelineSettings } from './core.ts';
import { FakeHelper, FakeVoice, ManualClock, settle } from './testing-fakes.ts';

const SETTINGS: PipelineSettings = {
  name: 'Vega',
  wakePhrases: ['ei {nome}'],
  voice: 'pm_santa',
  glossary: [],
};

const BUILT_IN_MIC = {
  id: 'built-in-mic',
  name: 'MacBook Microphone',
  transport: 'builtIn' as const,
};
const SPEAKERS = {
  id: 'built-in-speakers',
  name: 'MacBook Speakers',
  transport: 'builtIn' as const,
};
const USB_MIC = { id: 'usb-mic', name: 'Desk Microphone', transport: 'usb' as const };
const HEADSET_IN = { id: 'headset-in', name: 'Office Headset', transport: 'bluetooth' as const };
const HEADSET_OUT = { id: 'headset-out', name: 'Office Headset', transport: 'bluetooth' as const };

type Device = typeof BUILT_IN_MIC | typeof USB_MIC | typeof HEADSET_IN;
type OutputDevice = typeof SPEAKERS | typeof HEADSET_OUT;

interface ViewParts {
  input: Device | null;
  output: OutputDevice | null;
  inputs?: Device[];
  outputs?: OutputDevice[];
  preferredInput?: string | null;
}

function viewOf({ input, output, inputs, outputs, preferredInput = null }: ViewParts) {
  return {
    input,
    output,
    inputs: inputs ?? (input === null ? [] : [input]),
    outputs: outputs ?? (output === null ? [] : [output]),
    preferredInput,
    preferredOutput: null,
  };
}

const CALL_PROFILE_MONO = { sampleRate: 16_000, channels: 1 };
const CALL_PROFILE_TAP = { sampleRate: 16_000, channels: 2 };
const MUSIC_PROFILE = { sampleRate: 44_100, channels: 2 };
const BUILT_IN_MONO = { sampleRate: 48_000, channels: 1 };

const LAPTOP = viewOf({ input: BUILT_IN_MIC, output: SPEAKERS });
const HEADSET = viewOf({ input: HEADSET_IN, output: HEADSET_OUT });

async function started(logger: PipelineLogger, settings: () => PipelineSettings = () => SETTINGS) {
  const helper = new FakeHelper();
  helper.results.set('audio.setPreferredDevices', LAPTOP);
  const pipeline = createPipelineCore({
    helper,
    voice: new FakeVoice(),
    clock: new ManualClock(),
    settings,
    logger,
  });
  await pipeline.start();
  await settle();
  return { helper, pipeline };
}

const QUIET: PipelineLogger = { warn: () => undefined, info: () => undefined };

describe('the audio devices the helper follows', () => {
  it('are read at start, logged, and shown in the diagnostics', async () => {
    const infos: string[] = [];
    const { pipeline } = await started({ warn: () => undefined, info: (line) => infos.push(line) });
    expect(infos).toEqual([
      'audio devices: input MacBook Microphone (builtIn), output MacBook Speakers (builtIn)',
    ]);
    expect(pipeline.diagnostics()).toMatchObject({
      inputDevice: 'MacBook Microphone',
      outputDevice: 'MacBook Speakers',
    });
  });

  it('follow every change the helper announces, including a side with no device', async () => {
    const infos: string[] = [];
    const { helper, pipeline } = await started({
      warn: () => undefined,
      info: (line) => infos.push(line),
    });
    helper.emit('audio.devicesChanged', HEADSET);
    expect(pipeline.diagnostics()).toMatchObject({
      inputDevice: 'Office Headset',
      outputDevice: 'Office Headset',
    });
    helper.emit('audio.devicesChanged', viewOf({ input: null, output: HEADSET_OUT }));
    expect(pipeline.diagnostics().inputDevice).toBeNull();
    expect(infos.slice(1)).toEqual([
      'audio devices: input Office Headset (bluetooth), output Office Headset (bluetooth)',
      'audio devices: input none, output Office Headset (bluetooth)',
    ]);
  });

  it('each capture start logs how long the microphone took to deliver its first audio, on which device and format, and whether the engine was kept from the last capture', async () => {
    const infos: string[] = [];
    const { helper, pipeline } = await started({
      warn: () => undefined,
      info: (line) => infos.push(line),
    });
    const openAndClose = async (): Promise<void> => {
      pipeline.send({ kind: 'open_microphone', glossary: [] });
      await settle();
      pipeline.send({ kind: 'close_microphone' });
      await settle();
    };
    const firstAudio = {
      afterMs: 1834,
      attempts: 1,
      engineRestarts: 1,
      input: HEADSET_IN,
      inputFormat: CALL_PROFILE_MONO,
    };
    helper.results.set('capture.start', { firstAudio: { ...firstAudio, engine: 'built' } });
    await openAndClose();
    helper.results.set('capture.start', {
      firstAudio: { ...firstAudio, afterMs: 212, engineRestarts: 0, engine: 'kept' },
    });
    await openAndClose();
    helper.results.set('capture.start', { firstAudio: { ...firstAudio, engine: null } });
    await openAndClose();
    helper.results.set('capture.start', { firstAudio: null });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(infos.slice(1)).toEqual([
      'capture started: first audio after 1834 ms, input Office Headset (bluetooth, 16000 Hz x1), attempts 1, engine restarts 1, new engine',
      'capture started: first audio after 212 ms, input Office Headset (bluetooth, 16000 Hz x1), attempts 1, engine restarts 0, kept engine',
      'capture started: first audio after 1834 ms, input Office Headset (bluetooth, 16000 Hz x1), attempts 1, engine restarts 1',
    ]);
  });

  it('are still kept when the logger only takes warnings', async () => {
    const warnings: string[] = [];
    const { helper, pipeline } = await started({ warn: (line) => warnings.push(line) });
    helper.emit('audio.devicesChanged', HEADSET);
    expect(pipeline.diagnostics().outputDevice).toBe('Office Headset');
    expect(warnings).toEqual([]);
  });
});

describe('the devices the person chose for the assistant', () => {
  it('are sent to the helper at start, as device ids or null for the Mac default', async () => {
    const { helper } = await started(QUIET, () => ({
      ...SETTINGS,
      inputDeviceId: 'usb-mic',
      outputDeviceId: null,
    }));
    expect(helper.last('audio.setPreferredDevices')).toEqual({ input: 'usb-mic', output: null });
    const { helper: automatic } = await started(QUIET);
    expect(automatic.last('audio.setPreferredDevices')).toEqual({ input: null, output: null });
  });

  it('are sent again only when the settings change them', async () => {
    let settings: PipelineSettings = SETTINGS;
    const { helper, pipeline } = await started(QUIET, () => settings);
    helper.sent.length = 0;
    pipeline.settingsChanged();
    await settle();
    expect(helper.names()).not.toContain('audio.setPreferredDevices');
    settings = { ...SETTINGS, outputDeviceId: 'headset-out' };
    pipeline.settingsChanged();
    await settle();
    expect(helper.last('audio.setPreferredDevices')).toEqual({
      input: null,
      output: 'headset-out',
    });
  });

  it('are sent again at the next settings change when the helper did not take them', async () => {
    let settings: PipelineSettings = SETTINGS;
    const { helper, pipeline } = await started(QUIET, () => settings);
    helper.failures.set('audio.setPreferredDevices', { code: 'helper.gone', message: 'gone' });
    settings = { ...SETTINGS, inputDeviceId: 'usb-mic' };
    pipeline.settingsChanged();
    await settle();
    helper.failures.delete('audio.setPreferredDevices');
    helper.sent.length = 0;
    pipeline.settingsChanged();
    await settle();
    expect(helper.names()).toContain('audio.setPreferredDevices');
  });

  it('come back with the lists of devices, shown without the transport, and every change reaches the listeners', async () => {
    const { helper, pipeline } = await started(QUIET);
    expect(pipeline.audioDevices()).toEqual({
      input: { id: 'built-in-mic', name: 'MacBook Microphone' },
      output: { id: 'built-in-speakers', name: 'MacBook Speakers' },
      inputs: [{ id: 'built-in-mic', name: 'MacBook Microphone' }],
      outputs: [{ id: 'built-in-speakers', name: 'MacBook Speakers' }],
    });
    const heard: AssistantAudioDevices[] = [];
    const stop = pipeline.listenAudioDevices((devices) => heard.push(devices));
    helper.emit(
      'audio.devicesChanged',
      viewOf({
        input: USB_MIC,
        output: SPEAKERS,
        inputs: [BUILT_IN_MIC, USB_MIC],
        preferredInput: 'usb-mic',
      }),
    );
    stop();
    helper.emit('audio.devicesChanged', HEADSET);
    expect(heard).toHaveLength(1);
    expect(heard[0]?.input).toEqual({ id: 'usb-mic', name: 'Desk Microphone' });
    expect(heard[0]?.inputs.map((device) => device.id)).toEqual(['built-in-mic', 'usb-mic']);
  });

  it('a new device in the list that changes nothing in use is not logged again', async () => {
    const infos: string[] = [];
    const { helper } = await started({ warn: () => undefined, info: (line) => infos.push(line) });
    helper.emit(
      'audio.devicesChanged',
      viewOf({ input: BUILT_IN_MIC, output: SPEAKERS, inputs: [BUILT_IN_MIC, USB_MIC] }),
    );
    expect(infos).toEqual([
      'audio devices: input MacBook Microphone (builtIn), output MacBook Speakers (builtIn)',
    ]);
  });

  it('are none before the helper answered', () => {
    const pipeline = createPipelineCore({
      helper: new FakeHelper(),
      voice: new FakeVoice(),
      clock: new ManualClock(),
      settings: () => SETTINGS,
      logger: QUIET,
    });
    expect(pipeline.audioDevices()).toBeNull();
  });
});

describe('the audio engines the helper starts', () => {
  async function logged() {
    const infos: string[] = [];
    const warnings: string[] = [];
    const { helper, pipeline } = await started({
      warn: (line) => warnings.push(line),
      info: (line) => infos.push(line),
    });
    infos.length = 0;
    return { helper, pipeline, infos, warnings };
  }

  it('log the device, the Bluetooth profile and the negotiated format, once until they change', async () => {
    const { helper, infos } = await logged();
    const speechOnMusic = {
      role: 'output' as const,
      input: null,
      output: { device: HEADSET_OUT, format: MUSIC_PROFILE, profile: 'music' as const },
    };
    helper.emit('audio.engineStarted', speechOnMusic);
    helper.emit('audio.engineStarted', speechOnMusic);
    helper.emit('audio.engineStarted', {
      role: 'voice',
      input: { device: HEADSET_IN, format: CALL_PROFILE_TAP, profile: 'call' },
      output: { device: HEADSET_OUT, format: CALL_PROFILE_MONO, profile: 'call' },
    });
    helper.emit('audio.engineStarted', {
      role: 'output',
      input: null,
      output: { device: HEADSET_OUT, format: CALL_PROFILE_MONO, profile: 'call' },
    });
    expect(infos).toEqual([
      'audio engine: output on output Office Headset (bluetooth, music profile, 44100 Hz x2)',
      'audio engine: voice on input Office Headset (bluetooth, call profile, 16000 Hz x2), ' +
        'output Office Headset (bluetooth, call profile, 16000 Hz x1)',
      'audio engine: output on output Office Headset (bluetooth, call profile, 16000 Hz x1)',
    ]);
  });

  it('name the Mac microphone and the headphones apart when the headphones have no microphone', async () => {
    const { helper, infos } = await logged();
    helper.emit('audio.engineStarted', {
      role: 'voice',
      input: { device: BUILT_IN_MIC, format: BUILT_IN_MONO, profile: null },
      output: { device: HEADSET_OUT, format: MUSIC_PROFILE, profile: 'music' },
    });
    expect(infos).toEqual([
      'audio engine: voice on input MacBook Microphone (builtIn, 48000 Hz x1), ' +
        'output Office Headset (bluetooth, music profile, 44100 Hz x2)',
    ]);
  });

  it('a speech output that fails to start is a warning and a failed output, and the next start is logged again', async () => {
    const { helper, pipeline, infos, warnings } = await logged();
    const outputs: string[] = [];
    pipeline.listenHealth((event) => {
      if (event.kind === 'output') outputs.push(`${event.state}:${String(event.reason)}`);
    });
    const speechOnMusic = {
      role: 'output' as const,
      input: null,
      output: { device: HEADSET_OUT, format: MUSIC_PROFILE, profile: 'music' as const },
    };
    helper.emit('audio.engineStarted', speechOnMusic);
    helper.emit('audio.engineFailed', {
      role: 'output',
      message: 'The audio engine did not start',
    });
    helper.emit('audio.engineStarted', speechOnMusic);
    expect(warnings).toEqual(['audio engine failed: output: The audio engine did not start']);
    expect(outputs).toEqual(['failed:The audio engine did not start']);
    expect(infos).toHaveLength(2);
  });

  it('a capture engine that fails while the microphone is open shows the microphone failed', async () => {
    const { helper, pipeline, warnings } = await logged();
    helper.results.set('capture.start', { firstAudio: null });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    helper.emit('audio.engineFailed', {
      role: 'voice',
      message:
        'The microphone (Office Headset, bluetooth, 16000 Hz x1) started but delivered no audio in 6.0 s.',
    });
    expect(warnings).toContain(
      'audio engine failed: voice: The microphone (Office Headset, bluetooth, 16000 Hz x1) started but delivered no audio in 6.0 s.',
    );
    expect(pipeline.health()).toMatchObject({
      microphone: 'failed',
      microphoneReason:
        'The microphone (Office Headset, bluetooth, 16000 Hz x1) started but delivered no audio in 6.0 s.',
    });
  });

  it('a capture engine failure before the microphone opened is only logged, the capture start reports it', async () => {
    const { helper, pipeline, warnings } = await logged();
    helper.emit('audio.engineFailed', { role: 'input', message: 'There is no input device.' });
    expect(warnings).toEqual(['audio engine failed: input: There is no input device.']);
    expect(pipeline.health().microphone).toBe('off');
  });
});
