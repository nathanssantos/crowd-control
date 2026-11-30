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

  it('each capture start logs how long the microphone took to deliver its first audio, on which device', async () => {
    const infos: string[] = [];
    const { helper, pipeline } = await started({
      warn: () => undefined,
      info: (line) => infos.push(line),
    });
    helper.results.set('capture.start', {
      firstAudio: { afterMs: 1834, attempts: 1, engineRestarts: 1, input: HEADSET_IN },
    });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    pipeline.send({ kind: 'close_microphone' });
    await settle();
    helper.results.set('capture.start', { firstAudio: null });
    pipeline.send({ kind: 'open_microphone', glossary: [] });
    await settle();
    expect(infos.slice(1)).toEqual([
      'capture started: first audio after 1834 ms, input Office Headset (bluetooth), attempts 1, engine restarts 1',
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
