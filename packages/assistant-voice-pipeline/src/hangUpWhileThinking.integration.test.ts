import { type Brain, type BrainEvent, type BrainTurn } from '@crowd-control/assistant-runtime';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Rig,
  type RuntimeWatch,
  startRuntimeOn,
  spokenWav,
  TEST_NAME,
  uptimeNs,
  waitFor,
} from './integration-rig.ts';

const THINKING_MS = 1000 * 20; // 20 s
const AFTER_THE_CONTINUATION_SECONDS = 9;
const SPOKEN_BEFORE_THE_TAP_MS = 1800;
const TAP_HELD_MS = 100;
const WINDOW_SECONDS = 30;
const ANSWER = 'Certo, abri.';
const rig = new Rig();
let watch: RuntimeWatch;
const turns: BrainTurn[] = [];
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
      for (const listener of [...brainListeners])
        listener({ kind: 'piece', turnId: turn.turnId, text: ANSWER });
      for (const listener of [...brainListeners])
        listener({ kind: 'done', turnId: turn.turnId, waitsForYou: false });
    }, THINKING_MS);
  },
  interrupt: () => undefined,
};

beforeAll(async () => {
  await rig.start();
  watch = startRuntimeOn({ rig, brain: slowBrain, conversationIdleSeconds: WINDOW_SECONDS });
});

afterAll(async () => {
  await rig.close();
});

describe('a hang-up while the turn thinks, with the real voice process', () => {
  it('what the person was saying is sent as the next message, and the answer of the turn is still spoken', async () => {
    await rig.play(
      spokenWav(rig.root, 'tap-while-thinking', [
        1.0,
        `Ei, ${TEST_NAME}, abre o relatório da loja.`,
        AFTER_THE_CONTINUATION_SECONDS,
        'Olha a carinha que eu fiz no painel do loop.',
        3.0,
      ]),
    );
    await rig.running.helper.command('test.setCaptureFile', {
      path: rig.silence(THINKING_MS / 1000 + 30).path,
      atNextStart: true,
    });
    await waitFor(() => turns.length === 1, 60_000, 'the first request');
    const firstRequestAt = uptimeNs();
    await rig.next('speech_started', firstRequestAt, 30_000);
    await new Promise((resolve) => setTimeout(resolve, SPOKEN_BEFORE_THE_TAP_MS));
    expect(watch.runtime.status()).toMatchObject({ state: 'thinking', conversation: 'open' });
    const pressedAt = uptimeNs();
    watch.runtime.talk('press');
    await new Promise((resolve) => setTimeout(resolve, TAP_HELD_MS));
    watch.runtime.talk('release');
    expect(watch.runtime.status()).toMatchObject({ state: 'thinking', conversation: 'asleep' });
    const answerOfTheFirstTurn = await rig.next('spoken', pressedAt, THINKING_MS);
    expect(answerOfTheFirstTurn.event.completed).toBe(true);
    await waitFor(() => turns.length === 2, 10_000, 'the speech before the hang-up as a message');
    expect(turns[0]?.text.toLowerCase()).toContain('relatório');
    expect(turns[1]?.text.toLowerCase()).toContain('carinha');
  });
});
