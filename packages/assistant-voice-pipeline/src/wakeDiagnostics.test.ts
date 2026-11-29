import { describe, expect, it } from 'vitest';
import { createPipelineCore, type WakeDiagnosticsEvent } from './core.ts';
import { FakeHelper, FakeVoice, ManualClock, settle } from './testing-fakes.ts';

const UNTIL_AT_MS = Date.UTC(2026, 10, 28, 12, 5);
const HEARD_START_MS = Date.UTC(2026, 10, 28, 12, 1);
const HEARD_END_MS = HEARD_START_MS + 1200;

async function started() {
  const voice = new FakeVoice();
  const pipeline = createPipelineCore({
    helper: new FakeHelper(),
    voice,
    clock: new ManualClock(),
    settings: () => ({ name: 'Vega', wakePhrases: ['ei {nome}'], voice: 'pm_santa', glossary: [] }),
    logger: { warn: () => undefined },
  });
  const events: WakeDiagnosticsEvent[] = [];
  pipeline.listenWakeDiagnostics((event) => events.push(event));
  await pipeline.start();
  await settle();
  return { voice, pipeline, events };
}

function heardByTheVoice(voice: FakeVoice): void {
  voice.emit({
    name: 'wake.heard',
    at: HEARD_END_MS,
    data: {
      outcome: 'noWakePhrase',
      text: 'E aí, Taras',
      lonePhraseText: 'Ei, Taras.',
      seconds: 1.2,
      audioStartAt: HEARD_START_MS,
      audioEndAt: HEARD_END_MS,
    },
  });
}

describe('wake diagnostics through the pipeline', () => {
  it('turning them on sends wake.diagnose and gives back when they end', async () => {
    const { voice, pipeline } = await started();
    voice.results.set('wake.diagnose', { enabled: true, untilAt: UNTIL_AT_MS });
    expect(await pipeline.diagnoseWake(true)).toEqual({
      untilAt: new Date(UNTIL_AT_MS).toISOString(),
    });
    expect(voice.last('wake.diagnose')).toEqual({ enabled: true });
  });

  it('a failed wake.diagnose reaches the caller instead of being swallowed', async () => {
    const { voice, pipeline } = await started();
    voice.failures.add('wake.diagnose');
    await expect(pipeline.diagnoseWake(true)).rejects.toThrow('wake.diagnose failed');
  });

  it('every wake.heard reaches the listeners with its times as ISO dates', async () => {
    const { voice, events } = await started();
    heardByTheVoice(voice);
    expect(events).toEqual([
      {
        kind: 'heard',
        heard: {
          outcome: 'noWakePhrase',
          text: 'E aí, Taras',
          lonePhraseText: 'Ei, Taras.',
          seconds: 1.2,
          audioStartAt: new Date(HEARD_START_MS).toISOString(),
          audioEndAt: new Date(HEARD_END_MS).toISOString(),
        },
      },
    ]);
  });

  it('diagnostics that expire in the voice process end for the listeners', async () => {
    const { voice, events } = await started();
    voice.emit({ name: 'wake.diagnostics', at: UNTIL_AT_MS, data: { enabled: false } });
    expect(events).toEqual([{ kind: 'ended' }]);
  });

  it('a voice process that comes back without diagnostics ends the ones that were on', async () => {
    const { voice, pipeline, events } = await started();
    voice.results.set('wake.diagnose', { enabled: true, untilAt: UNTIL_AT_MS });
    await pipeline.diagnoseWake(true);
    voice.connectionChanged('reconnecting');
    voice.connectionChanged('connected');
    await settle();
    expect(events).toEqual([{ kind: 'ended' }]);
  });

  it('a voice process that reconnects still diagnosing keeps the diagnostics on', async () => {
    const { voice, pipeline, events } = await started();
    voice.results.set('wake.diagnose', { enabled: true, untilAt: UNTIL_AT_MS });
    await pipeline.diagnoseWake(true);
    voice.results.set('voice.hello', {
      protocolVersion: 1,
      models: {},
      captureConnected: true,
      wakeDiagnosticsUntilAt: UNTIL_AT_MS,
    });
    voice.connectionChanged('reconnecting');
    voice.connectionChanged('connected');
    await settle();
    expect(events).toEqual([]);
  });

  it('a listener that leaves hears nothing more', async () => {
    const { voice, pipeline } = await started();
    const heard: WakeDiagnosticsEvent[] = [];
    const leave = pipeline.listenWakeDiagnostics((event) => heard.push(event));
    leave();
    heardByTheVoice(voice);
    expect(heard).toEqual([]);
  });

  it('dispose drops the wake diagnostics listeners', async () => {
    const { voice, pipeline, events } = await started();
    pipeline.dispose();
    heardByTheVoice(voice);
    expect(events).toEqual([]);
  });
});
