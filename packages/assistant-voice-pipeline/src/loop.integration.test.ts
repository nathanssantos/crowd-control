import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import {
  type AssistantRuntime,
  type Brain,
  type BrainEvent,
  createAssistantRuntime,
} from '@crowd-control/assistant-runtime';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { realClock, Rig, spokenWav, TEST_NAME, uptimeNs, waitFor } from './integration-rig.ts';
import { ECHO_TAIL_MS } from './pipelineTypes.ts';

const RUNS = Number(process.env.PIPELINE_MEASURE_RUNS ?? '5');
const ANSWER = 'Certo, já faço.';
const RELEASE_AFTER_SPEECH_S = 0.3;
const PLAYING_BEFORE_STOP_MS = 300;

const rig = new Rig();
let runtime: AssistantRuntime;
const brainListeners = new Set<(event: BrainEvent) => void>();
const instantBrain: Brain = {
  listen: (listener) => {
    brainListeners.add(listener);
    return () => {
      brainListeners.delete(listener);
    };
  },
  send: (turn) => {
    queueMicrotask(() => {
      for (const listener of [...brainListeners])
        listener({ kind: 'piece', turnId: turn.turnId, text: ANSWER });
      for (const listener of [...brainListeners])
        listener({ kind: 'done', turnId: turn.turnId, waitsForYou: false });
    });
  },
  interrupt: () => undefined,
};

interface Run {
  speechEndToUtteranceMs: number;
  utteranceToAnswerMs: number;
  totalMs: number;
}

const measured: Record<string, Run[]> = { wake: [], pushToTalk: [] };
const stops: { spokenFalseMs: number; silencedAfterMs: number }[] = [];

function summary(values: number[]): { min: number; median: number; max: number; values: number[] } {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[middle] ?? 0);
  return { min: sorted[0] ?? 0, median, max: sorted.at(-1) ?? 0, values };
}

function nextAnswerStart(after: number): Promise<{ speech: string; outputStartUptimeNs: number }> {
  return new Promise((resolve) => {
    const stop = rig.running.helper.on('play.started', (data) => {
      if (data.outputStartUptimeNs < after) return;
      stop();
      resolve({ speech: data.speech, outputStartUptimeNs: data.outputStartUptimeNs });
    });
  });
}

beforeAll(async () => {
  await rig.start();
  runtime = createAssistantRuntime({
    voice: rig.running.pipeline,
    brain: instantBrain,
    settings: () => ({ ...DEFAULT_ASSISTANT_SETTINGS, name: TEST_NAME, wakeByVoice: true }),
    persona: () => ({ prompt: '', honesty: 90, humor: 75 }),
    clock: realClock,
    newId: () => randomBytes(8).toString('hex'),
    onStatus: () => undefined,
    onCaption: () => undefined,
    onLevels: () => undefined,
    changeSettings: () => undefined,
    onDictation: () => undefined,
  });
  runtime.start();
  for (const name of [
    'play.started',
    'play.finished',
    'play.stopped',
    'capture.started',
    'capture.stopped',
  ] as const) {
    rig.running.helper.on(name, (data, uptime) => helperLog.push({ name, uptimeNs: uptime, data }));
  }
});

const helperLog: { name: string; uptimeNs: number; data: unknown }[] = [];

afterAll(async () => {
  const events = process.env.PIPELINE_EVENTS_OUT;
  if (events !== undefined) {
    writeFileSync(
      events,
      `${JSON.stringify({ port: rig.received.filter((each) => each.event.kind !== 'levels'), helper: helperLog }, null, 1)}\n`,
    );
  }
  const out = process.env.PIPELINE_MEASURE_OUT;
  if (out !== undefined) {
    const report = Object.fromEntries(
      Object.entries(measured).map(([path, runs]) => [
        path,
        {
          speechEndToUtteranceMs: summary(runs.map((run) => run.speechEndToUtteranceMs)),
          utteranceToAnswerMs: summary(runs.map((run) => run.utteranceToAnswerMs)),
          totalMs: summary(runs.map((run) => run.totalMs)),
        },
      ]),
    );
    const stop = {
      spokenFalseMs: summary(stops.map((each) => each.spokenFalseMs)),
      silencedAfterMs: summary(stops.map((each) => each.silencedAfterMs)),
    };
    writeFileSync(
      out,
      `${JSON.stringify({ date: new Date().toISOString(), runs: RUNS, report, stop }, null, 2)}\n`,
    );
  }
  await rig.close();
});

describe('the whole voice loop, with a brain that answers at once', () => {
  it('a wake phrase with a request is answered on the helper output', async () => {
    const wav = spokenWav(rig.root, 'loop-wake', [
      1.0,
      `Ei, ${TEST_NAME}, abre o loop da loja.`,
      2.5,
    ]);
    for (let run = 0; run < RUNS; run += 1) {
      const marker = uptimeNs();
      const answer = nextAnswerStart(rig.helperNow());
      const captureStart = await rig.play(wav);
      const speechEnd = captureStart + wav.speechEndSeconds * 1e9;
      const utterance = await rig.next('utterance', marker, 60_000);
      const { speech, outputStartUptimeNs } = await answer;
      const utteranceAt = rig.toHelperClock(utterance.uptimeNs);
      measured.wake?.push({
        speechEndToUtteranceMs: (utteranceAt - speechEnd) / 1e6,
        utteranceToAnswerMs: (outputStartUptimeNs - utteranceAt) / 1e6,
        totalMs: (outputStartUptimeNs - speechEnd) / 1e6,
      });
      await rig.next('spoken', marker, 30_000, (event) => event.speechId === speech);
      await rig.followUpOpen();
    }
    expect(measured.wake).toHaveLength(RUNS);
  });

  it('a push-to-talk request with no call is answered on the helper output, and opens no call', async () => {
    const wav = spokenWav(rig.root, 'loop-ptt', [0.5, 'Pausa o loop do crowd control.', 1.5]);
    const { helper, pipeline } = rig.running;
    if (runtime.status().conversation === 'open') runtime.talk('tap');
    for (let run = 0; run < RUNS; run += 1) {
      await rig.stopCapture();
      await helper.command('test.setCaptureFile', { path: wav.path });
      const marker = uptimeNs();
      const answer = nextAnswerStart(rig.helperNow());
      const captureStarted = new Promise<number>((resolve) => {
        const stop = helper.on('capture.started', (data) => {
          stop();
          resolve(data.startedAtUptimeNs ?? 0);
        });
      });
      await helper.command('test.injectHotkey', { phase: 'pressed' });
      const captureStart = await captureStarted;
      const releaseAt = captureStart + (wav.speechEndSeconds + RELEASE_AFTER_SPEECH_S) * 1e9;
      await waitFor(() => rig.helperNow() >= releaseAt, 15_000, 'the release moment');
      const releasedAt = rig.helperNow();
      await helper.command('test.injectHotkey', { phase: 'released' });
      const utterance = await rig.next('utterance', marker, 60_000);
      const { speech, outputStartUptimeNs } = await answer;
      const utteranceAt = rig.toHelperClock(utterance.uptimeNs);
      measured.pushToTalk?.push({
        speechEndToUtteranceMs: (utteranceAt - releasedAt) / 1e6,
        utteranceToAnswerMs: (outputStartUptimeNs - utteranceAt) / 1e6,
        totalMs: (outputStartUptimeNs - releasedAt) / 1e6,
      });
      await rig.next('spoken', marker, 30_000, (event) => event.speechId === speech);
      await new Promise((resolve) => setTimeout(resolve, ECHO_TAIL_MS * 2));
      expect(runtime.status().conversation).toBe('asleep');
      expect(pipeline.diagnostics().pushToTalk).toBe('none');
    }
    expect(measured.pushToTalk).toHaveLength(RUNS);
  });

  it('stop_speaking cuts the answer and reports it', async () => {
    const { pipeline, helper } = rig.running;
    for (let run = 0; run < RUNS; run += 1) {
      const speechId = `stop-${String(run)}`;
      const audibleFrom = new Promise<number>((resolve) => {
        const leave = helper.on('play.started', (data) => {
          if (data.speech !== speechId) return;
          leave();
          resolve(data.audibleFromUptimeNs);
        });
      });
      const silenced = new Promise<number>((resolve) => {
        const leave = helper.on('play.stopped', (data) => {
          leave();
          resolve(data.silencedAfterMs);
        });
      });
      pipeline.send({
        kind: 'speak',
        speechId,
        text: 'O loop da loja está parado desde cedo e eu já avisei o time.',
        voice: 'pm_alex',
      });
      await rig.audibleFor(await audibleFrom, PLAYING_BEFORE_STOP_MS);
      const sentAt = uptimeNs();
      pipeline.send({ kind: 'stop_speaking' });
      const spoken = await rig.next(
        'spoken',
        sentAt,
        5_000,
        (event) => event.speechId === speechId,
      );
      stops.push({
        spokenFalseMs: (spoken.uptimeNs - sentAt) / 1e6,
        silencedAfterMs: await silenced,
      });
      expect(spoken.event.completed).toBe(false);
    }
  });
});
