import { randomBytes } from 'node:crypto';
import {
  type Brain,
  type BrainEvent,
  createAssistantRuntime,
} from '@crowd-control/assistant-runtime';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { realClock, Rig, spokenWav, TEST_NAME, uptimeNs } from './integration-rig.ts';

const WINDOW_SECONDS = 8;
const AFTER_THE_CONTINUATION_SECONDS = 7;
const ANSWER = 'Certo.';
const rig = new Rig();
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
  createAssistantRuntime({
    voice: rig.running.pipeline,
    brain: instantBrain,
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

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
    await wait((WINDOW_SECONDS + 2) * 1000);
    const marker = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'follow-call', [1.0, `Ei, ${TEST_NAME}, abre o loop da loja.`, 0.6]),
    );
    await nextCapture(rig.silence(WINDOW_SECONDS * 3).path);
    await rig.next('utterance', marker, 60_000);
    await rig.next('spoken', marker, 30_000);
    await wait((WINDOW_SECONDS + 2) * 1000);
    const late = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'follow-late', [0.8, 'Pausa o loop do crowd control.', 2.0]),
    );
    await wait(8000);
    expect(
      rig.received.filter((each) => each.uptimeNs > late && each.event.kind === 'utterance'),
    ).toEqual([]);
  });
});
