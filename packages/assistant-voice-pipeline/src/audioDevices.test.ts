import { describe, expect, it } from 'vitest';
import { createPipelineCore, type PipelineLogger, type PipelineSettings } from './core.ts';
import { FakeHelper, FakeVoice, ManualClock, settle } from './testing-fakes.ts';

const SETTINGS: PipelineSettings = {
  name: 'Vega',
  wakePhrases: ['ei {nome}'],
  voice: 'pm_santa',
  glossary: [],
};

const LAPTOP = {
  input: { id: 'built-in-mic', name: 'MacBook Microphone', transport: 'builtIn' as const },
  output: { id: 'built-in-speakers', name: 'MacBook Speakers', transport: 'builtIn' as const },
};

const HEADSET = {
  input: { id: 'headset-in', name: 'Office Headset', transport: 'bluetooth' as const },
  output: { id: 'headset-out', name: 'Office Headset', transport: 'bluetooth' as const },
};

async function started(logger: PipelineLogger) {
  const helper = new FakeHelper();
  helper.results.set('audio.devices', LAPTOP);
  const pipeline = createPipelineCore({
    helper,
    voice: new FakeVoice(),
    clock: new ManualClock(),
    settings: () => SETTINGS,
    logger,
  });
  await pipeline.start();
  await settle();
  return { helper, pipeline };
}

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
    helper.emit('audio.devicesChanged', { input: null, output: HEADSET.output });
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
      firstAudio: { afterMs: 1834, attempts: 1, engineRestarts: 1, input: HEADSET.input },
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
