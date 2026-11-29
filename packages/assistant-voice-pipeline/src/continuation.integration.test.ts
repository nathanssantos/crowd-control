import { randomBytes } from 'node:crypto';
import {
  type Brain,
  type BrainEvent,
  type BrainTurn,
  createAssistantRuntime,
} from '@crowd-control/assistant-runtime';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { realClock, Rig, spokenWav, TEST_NAME, uptimeNs, waitFor } from './integration-rig.ts';

const THINKING_MS = 1000 * 9; // 9 s
const PAUSE_SECONDS = 1.5;
const WINDOW_SECONDS = 2;
const CLIPPED_SECONDS = 0.12;
const ANSWER = 'Certo.';
const rig = new Rig();
const turns: BrainTurn[] = [];
const interrupted: string[] = [];
const brainListeners = new Set<(event: BrainEvent) => void>();
const slowBrain: Brain = {
  listen: (listener) => {
    brainListeners.add(listener);
    return () => {
      brainListeners.delete(listener);
    };
  },
  send: (turn) => {
    turns.push(turn);
    setTimeout(() => {
      if (interrupted.includes(turn.turnId)) return;
      for (const listener of [...brainListeners])
        listener({ kind: 'piece', turnId: turn.turnId, text: ANSWER });
      for (const listener of [...brainListeners])
        listener({ kind: 'done', turnId: turn.turnId, waitsForYou: false });
    }, THINKING_MS);
  },
  interrupt: (turnId) => {
    interrupted.push(turnId);
  },
};

beforeAll(async () => {
  await rig.start();
  createAssistantRuntime({
    voice: rig.running.pipeline,
    brain: slowBrain,
    settings: () => ({
      ...DEFAULT_ASSISTANT_SETTINGS,
      name: TEST_NAME,
      wakeByVoice: true,
      conversationIdleSeconds: WINDOW_SECONDS,
    }),
    persona: () => ({ prompt: '', honesty: 90, humor: 75 }),
    clock: realClock,
    newId: () => randomBytes(8).toString('hex'),
    onStatus: () => undefined,
    onCaption: () => undefined,
    onLevels: () => undefined,
    changeSettings: () => undefined,
    onDictation: () => undefined,
  }).start();
});

afterAll(async () => {
  await rig.close();
});

const answered = () => turns.filter((turn) => !interrupted.includes(turn.turnId));

const thenSilence = () =>
  rig.running.helper.command('test.setCaptureFile', {
    path: rig.silence(THINKING_MS / 1000 + 20).path,
    atNextStart: true,
  });

describe('a pause in the middle of a request, with the real voice process', () => {
  it('the rest of the request after a pause reaches the brain joined to the start, as one turn', async () => {
    const before = turns.length;
    const marker = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'paused', [
        1.0,
        `Ei, ${TEST_NAME}, abre o relatório`,
        PAUSE_SECONDS,
        'do mês passado.',
        3.0,
      ]),
    );
    await thenSilence();
    await rig.next('spoken', marker, 60_000);
    const mine = turns.slice(before);
    const kept = answered().filter((turn) => mine.includes(turn));
    expect(kept).toHaveLength(1);
    expect(kept[0]?.text.toLowerCase()).toContain('relatório');
    expect(kept[0]?.text.toLowerCase()).toContain('passado');
  });

  it('a sound in that window too short to be speech cancels nothing: the request is answered as it was', async () => {
    await new Promise((resolve) => setTimeout(resolve, (WINDOW_SECONDS + 1) * 1000));
    const before = turns.length;
    const marker = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'noisy', [
        1.0,
        `Ei, ${TEST_NAME}, abre o relatório.`,
        PAUSE_SECONDS,
        { say: 'Pausa.', seconds: CLIPPED_SECONDS },
        3.0,
      ]),
    );
    await thenSilence();
    await rig.next('spoken', marker, 60_000);
    await waitFor(() => turns.length > before, 1000, 'the turn');
    const mine = turns.slice(before);
    const request = rig.received.find(
      (each) => each.uptimeNs > marker && each.event.kind === 'utterance',
    );
    expect(
      rig.received.some(
        (each) =>
          request !== undefined &&
          each.uptimeNs > request.uptimeNs &&
          each.event.kind === 'speech_started',
      ),
    ).toBe(true);
    expect(mine.map((turn) => turn.text)).toHaveLength(1);
    expect(interrupted).not.toContain(mine[0]?.turnId);
    expect(mine[0]?.text.toLowerCase()).toContain('relatório');
  });
});
