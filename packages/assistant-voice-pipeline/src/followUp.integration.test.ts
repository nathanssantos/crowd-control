import { type Brain, type BrainEvent } from '@crowd-control/assistant-runtime';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Rig,
  type RuntimeWatch,
  startRuntimeOn,
  spokenWav,
  TEST_NAME,
  uptimeNs,
} from './integration-rig.ts';

const WINDOW_SECONDS = 8;
const AFTER_THE_CONTINUATION_SECONDS = 7;
const CLOSE_WAIT_MS = (WINDOW_SECONDS + 10) * 1000;
const ANSWER = 'Certo.';
const rig = new Rig();
let runtime: RuntimeWatch;
const turns: string[] = [];
const brainListeners = new Set<(event: BrainEvent) => void>();
const instantBrain: Brain = {
  listen: (listener) => {
    brainListeners.add(listener);
    return () => {
      brainListeners.delete(listener);
    };
  },
  send: (turn) => {
    turns.push(turn.text);
    queueMicrotask(() => {
      for (const listener of [...brainListeners])
        listener({ kind: 'piece', turnId: turn.turnId, text: ANSWER });
      for (const listener of [...brainListeners])
        listener({ kind: 'done', turnId: turn.turnId, waitsForYou: false });
    });
  },
  interrupt: () => undefined,
};

beforeAll(async () => {
  await rig.start();
  runtime = startRuntimeOn({ rig, brain: instantBrain, conversationIdleSeconds: WINDOW_SECONDS });
});

afterAll(async () => {
  await rig.close();
});

describe('the conversation stays open after an answer', () => {
  const nextCapture = (path: string) =>
    rig.running.helper.command('test.setCaptureFile', { path, atNextStart: true });

  it('a request without the name, inside the window, is delivered as the next turn', async () => {
    const marker = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'follow-call', [1.0, `Ei, ${TEST_NAME}, abre o loop da loja.`, 0.6]),
    );
    await nextCapture(
      spokenWav(rig.root, 'follow-nameless', [
        AFTER_THE_CONTINUATION_SECONDS,
        'Pausa o loop do crowd control.',
        WINDOW_SECONDS + 4,
      ]).path,
    );
    await rig.next('utterance', marker, 60_000);
    const spoken = await rig.next('spoken', marker, 30_000);
    const second = await rig.next('utterance', spoken.uptimeNs, 30_000);
    expect(second.event.utterance.text.toLowerCase()).toContain('pausa');
    expect(turns.at(-1)?.toLowerCase()).toContain('pausa');
  });

  it('after the window, a request without the name is not delivered', async () => {
    await runtime.conversationClosed(CLOSE_WAIT_MS);
    const marker = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'follow-call', [1.0, `Ei, ${TEST_NAME}, abre o loop da loja.`, 0.6]),
    );
    await nextCapture(rig.silence(WINDOW_SECONDS * 3).path);
    await rig.next('utterance', marker, 60_000);
    await rig.next('spoken', marker, 30_000);
    await runtime.conversationClosed(CLOSE_WAIT_MS);
    const late = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'follow-late', [
        0.8,
        'Pausa o loop do crowd control.',
        2.0,
        `Ei, ${TEST_NAME}, abre o loop da loja.`,
        1.0,
      ]),
    );
    const called = await rig.next('utterance', late, 60_000, (event) =>
      event.utterance.text.toLowerCase().includes('loja'),
    );
    expect(
      rig.received
        .filter((each) => each.uptimeNs > late && each.uptimeNs <= called.uptimeNs)
        .map((each) => each.event)
        .filter((event) => event.kind === 'utterance')
        .map((event) => event.utterance.text.toLowerCase()),
    ).toEqual([called.event.utterance.text.toLowerCase()]);
  });
});
