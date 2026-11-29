import { manualClock } from '@crowd-control/assistant-runtime/testing';
import type {
  WakeDiagnosticsEvent,
  WakeDiagnosticsWindow,
  WakeHeard,
} from '@crowd-control/assistant-voice-pipeline';
import { describe, expect, it } from 'vitest';
import {
  createWakeDiagnostics,
  type WakeDiagnosticsControl,
} from '../assistant/wake-diagnostics.ts';
import { createToolExecutors, executeTool, type ToolExecutorDependencies } from './tools.ts';
import {
  WAKE_DIAGNOSTICS_DID_NOT_TURN_ON,
  WAKE_DIAGNOSTICS_OFF,
  WAKE_DIAGNOSTICS_UNAVAILABLE,
} from './wake-heard-text.ts';

const UNTIL_AT = '2026-11-30T10:05:00.000Z';

const MISSED: WakeHeard = {
  outcome: 'noWakePhrase',
  text: 'E aí, Taras',
  lonePhraseText: 'Ei, Taras.',
  seconds: 1.2,
  audioStartAt: '2026-11-30T10:00:01.000Z',
  audioEndAt: '2026-11-30T10:00:02.200Z',
};

const TOO_QUIET: WakeHeard = {
  outcome: 'tooLittleVoice',
  text: null,
  lonePhraseText: null,
  seconds: 0.3,
  audioStartAt: '2026-11-30T10:00:05.000Z',
  audioEndAt: '2026-11-30T10:00:05.300Z',
};

function voiceAnswering(untilAt: string | null) {
  const listeners = new Set<(event: WakeDiagnosticsEvent) => void>();
  return {
    diagnoseWake: (enabled: boolean): Promise<WakeDiagnosticsWindow> =>
      Promise.resolve({ untilAt: enabled ? untilAt : null }),
    listenWakeDiagnostics: (listener: (event: WakeDiagnosticsEvent) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hear: (heard: WakeHeard) => {
      for (const listener of listeners) listener({ kind: 'heard', heard });
    },
  };
}

function runWith(diagnostics: WakeDiagnosticsControl | null) {
  const dependencies = {
    wakeDiagnostics: () => diagnostics,
  } as Partial<ToolExecutorDependencies> as ToolExecutorDependencies;
  const executors = createToolExecutors(dependencies);
  return (name: 'wake_diagnose' | 'read_wake_heard', input: Record<string, unknown> = {}) =>
    executeTool(executors, { name, input });
}

function rig(untilAt: string | null = UNTIL_AT) {
  const voice = voiceAnswering(untilAt);
  const diagnostics = createWakeDiagnostics(voice, manualClock());
  return { voice, run: runWith(diagnostics) };
}

describe('the brain tools for a missed wake', () => {
  it('turning wake diagnostics on says until when, and how to read them', async () => {
    const { run } = rig();
    expect(await run('wake_diagnose', { on: true })).toEqual({
      text: `Wake diagnostics are on until ${UNTIL_AT}. Ask the person to call you the way that failed, then read with read_wake_heard.`,
      isError: false,
    });
  });

  it('reading what was heard gives each try oldest first, with its outcome and texts', async () => {
    const { voice, run } = rig();
    await run('wake_diagnose', { on: true });
    voice.hear(MISSED);
    voice.hear(TOO_QUIET);
    const { text, isError } = await run('read_wake_heard');
    expect(isError).toBe(false);
    expect(text.split('\n')).toEqual([
      `Wake diagnostics are on until ${UNTIL_AT}. Heard 2, oldest first:`,
      '- 2026-11-30T10:00:02.200Z, 1.2 s: did not wake you: the small whisper wrote no wake phrase; the small whisper wrote “E aí, Taras”; the second hearing, with only the wake phrases, wrote “Ei, Taras.”',
      '- 2026-11-30T10:00:05.300Z, 0.3 s: did not wake you: too little voice, thrown away before any transcription; the small whisper wrote nothing',
    ]);
  });

  it('reading with diagnostics on and nothing heard says so', async () => {
    const { run } = rig();
    await run('wake_diagnose', { on: true });
    expect((await run('read_wake_heard')).text).toBe(
      `Wake diagnostics are on until ${UNTIL_AT}. Nothing heard yet outside a conversation.`,
    );
  });

  it('reading with diagnostics off says nothing is kept and how to turn them on', async () => {
    const { run } = rig();
    expect((await run('read_wake_heard')).text).toBe(
      'Wake diagnostics are off, so nothing is kept. Turn them on with wake_diagnose, then ask the person to call you again.',
    );
  });

  it('turning them off forgets what was heard', async () => {
    const { voice, run } = rig();
    await run('wake_diagnose', { on: true });
    voice.hear(MISSED);
    expect(await run('wake_diagnose', { on: false })).toEqual({
      text: WAKE_DIAGNOSTICS_OFF,
      isError: false,
    });
    expect((await run('read_wake_heard')).text).not.toContain('Taras');
  });

  it('a voice process that does not turn them on is refused', async () => {
    const { run } = rig(null);
    expect(await run('wake_diagnose', { on: true })).toEqual({
      text: WAKE_DIAGNOSTICS_DID_NOT_TURN_ON,
      isError: true,
    });
  });

  it('without a running voice both tools are refused', async () => {
    const run = runWith(null);
    const refusal = { text: WAKE_DIAGNOSTICS_UNAVAILABLE, isError: true };
    expect(await run('wake_diagnose', { on: true })).toEqual(refusal);
    expect(await run('read_wake_heard')).toEqual(refusal);
  });
});
