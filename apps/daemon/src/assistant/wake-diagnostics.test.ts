import { manualClock } from '@crowd-control/assistant-runtime/testing';
import type {
  WakeDiagnosticsEvent,
  WakeDiagnosticsWindow,
  WakeHeard,
} from '@crowd-control/assistant-voice-pipeline';
import { describe, expect, it } from 'vitest';
import {
  createWakeDiagnostics,
  WAKE_HEARD_KEPT,
  type WakeDiagnosticsVoice,
} from './wake-diagnostics.ts';

const FIVE_MINUTES_MS = 1000 * 60 * 5; // 5 min

interface FakeDiagnosticsVoice extends WakeDiagnosticsVoice {
  asked: boolean[];
  listeners: Set<(event: WakeDiagnosticsEvent) => void>;
  emit: (event: WakeDiagnosticsEvent) => void;
}

function fakeVoice(clock: ReturnType<typeof manualClock>): FakeDiagnosticsVoice {
  const fake: FakeDiagnosticsVoice = {
    asked: [],
    listeners: new Set(),
    diagnoseWake: (enabled): Promise<WakeDiagnosticsWindow> => {
      fake.asked.push(enabled);
      const untilAt = enabled
        ? new Date(clock.now().getTime() + FIVE_MINUTES_MS).toISOString()
        : null;
      return Promise.resolve({ untilAt });
    },
    listenWakeDiagnostics: (listener) => {
      fake.listeners.add(listener);
      return () => {
        fake.listeners.delete(listener);
      };
    },
    emit: (event) => {
      for (const listener of fake.listeners) listener(event);
    },
  };
  return fake;
}

function heard(text: string): WakeHeard {
  return {
    outcome: 'noWakePhrase',
    text,
    lonePhraseText: null,
    seconds: 1.1,
    audioStartAt: '2026-11-30T10:00:01.000Z',
    audioEndAt: '2026-11-30T10:00:02.100Z',
  };
}

function rig() {
  const clock = manualClock();
  const voice = fakeVoice(clock);
  const diagnostics = createWakeDiagnostics(voice, clock);
  const hear = (text: string) => {
    voice.emit({ kind: 'heard', heard: heard(text) });
  };
  return { clock, voice, diagnostics, hear };
}

describe('the wake diagnostics the service keeps', () => {
  it('turning them on asks the voice and keeps what is heard until they end', async () => {
    const { voice, diagnostics, hear } = rig();
    const view = await diagnostics.turnOn();
    expect(voice.asked).toEqual([true]);
    expect(view.untilAt).not.toBeNull();
    hear('E aí, Taras');
    expect(diagnostics.view().heard.map((each) => each.text)).toEqual(['E aí, Taras']);
  });

  it('nothing heard while they are off is kept', () => {
    const { diagnostics, hear } = rig();
    hear('conversa de outra pessoa');
    expect(diagnostics.view()).toEqual({ untilAt: null, heard: [] });
  });

  it('only the newest entries are kept, never more than the limit', async () => {
    const { diagnostics, hear } = rig();
    await diagnostics.turnOn();
    for (let index = 0; index <= WAKE_HEARD_KEPT; index += 1) hear(`fala ${String(index)}`);
    const texts = diagnostics.view().heard.map((each) => each.text);
    expect(texts).toHaveLength(WAKE_HEARD_KEPT);
    expect(texts[0]).toBe('fala 1');
    expect(texts.at(-1)).toBe(`fala ${String(WAKE_HEARD_KEPT)}`);
  });

  it('what was heard is forgotten when the voice process says they expired', async () => {
    const { voice, diagnostics, hear } = rig();
    await diagnostics.turnOn();
    hear('E aí, Taras');
    voice.emit({ kind: 'ended' });
    expect(diagnostics.view()).toEqual({ untilAt: null, heard: [] });
  });

  it('what was heard is forgotten at the end time even if the voice never says so', async () => {
    const { clock, diagnostics, hear } = rig();
    await diagnostics.turnOn();
    hear('E aí, Taras');
    clock.advance(FIVE_MINUTES_MS);
    expect(diagnostics.view()).toEqual({ untilAt: null, heard: [] });
  });

  it('turning them on again keeps what was heard and moves the end time', async () => {
    const { clock, diagnostics, hear } = rig();
    await diagnostics.turnOn();
    hear('E aí, Taras');
    clock.advance(FIVE_MINUTES_MS - 1000);
    await diagnostics.turnOn();
    clock.advance(2000);
    expect(diagnostics.view().heard).toHaveLength(1);
  });

  it('turning them off forgets what was heard and tells the voice', async () => {
    const { voice, diagnostics, hear } = rig();
    await diagnostics.turnOn();
    hear('E aí, Taras');
    expect(await diagnostics.turnOff()).toEqual({ untilAt: null, heard: [] });
    expect(voice.asked).toEqual([true, false]);
  });

  it('what was heard is forgotten even when the voice fails to turn them off', async () => {
    const { voice, diagnostics, hear } = rig();
    await diagnostics.turnOn();
    hear('E aí, Taras');
    voice.diagnoseWake = () => Promise.reject(new Error('the voice process is gone'));
    await expect(diagnostics.turnOff()).rejects.toThrow('the voice process is gone');
    hear('mais uma fala');
    expect(diagnostics.view()).toEqual({ untilAt: null, heard: [] });
  });

  it('stopping forgets what was heard and stops listening', async () => {
    const { voice, diagnostics, hear } = rig();
    await diagnostics.turnOn();
    hear('E aí, Taras');
    diagnostics.stop();
    expect(diagnostics.view()).toEqual({ untilAt: null, heard: [] });
    expect(voice.listeners.size).toBe(0);
  });
});
