import { randomBytes } from 'node:crypto';
import {
  type AssistantRuntime,
  type Brain,
  type BrainTurn,
  createAssistantRuntime,
} from '@crowd-control/assistant-runtime';
import { type AssistantStatus, DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rig, realClock, spokenWav, TEST_NAME, waitFor } from './integration-rig.ts';

const LEAD_IN_SECONDS = 0.5;
const PAUSE_SECONDS = 0.6;
const ROOM_AFTER_SECONDS = 30;
const TRANSCRIPT_WAIT_MS = 1000 * 60; // 1 min
const LONG_SENTENCES = [
  'Pede para a frente ajustar a dica do botão de calar a voz no círculo compacto.',
  'Hoje ela diz que o resto da resposta vai para a legenda, e isso não é mais verdade.',
  'O nome do botão e a versão Parar, de quando o assistente está trabalhando, continuam iguais.',
  'Também quero que ela procure outros textos da tela que ainda falem da legenda antiga.',
  'Se achar algum, ela troca pelo texto novo e me mostra a lista antes de entregar.',
  'Depois disso, roda os testes da tela e me avisa quanto tempo levou cada um.',
];
const SHORT_SENTENCE = 'Abre o relatório da loja e confere o frete de São Paulo.';

const rig = new Rig();
const turns: BrainTurn[] = [];
const quietBrain: Brain = {
  listen: () => () => undefined,
  send: (turn) => turns.push(turn),
  interrupt: () => undefined,
};

interface HoldWatch {
  runtime: AssistantRuntime;
  states: AssistantStatus['state'][];
  stop: () => void;
}

function watchRuntime(): HoldWatch {
  const states: AssistantStatus['state'][] = [];
  const runtime = createAssistantRuntime({
    voice: rig.running.pipeline,
    brain: quietBrain,
    settings: () => ({ ...DEFAULT_ASSISTANT_SETTINGS, name: TEST_NAME }),
    persona: () => ({ prompt: '', honesty: 90, humor: 75 }),
    clock: realClock,
    newId: () => randomBytes(8).toString('hex'),
    onStatus: (status) => states.push(status.state),
    onCaption: () => undefined,
    onLevels: () => undefined,
    changeSettings: () => undefined,
    onDictation: () => undefined,
  });
  runtime.start();
  return {
    runtime,
    states,
    stop: () => {
      runtime.dispose();
    },
  };
}

async function holdWhileSaying(
  name: string,
  spoken: { sentences: string[]; silenceBeforeReleaseSeconds: number },
): Promise<{ watch: HoldWatch; statesAtRelease: number; turnsBefore: number }> {
  const parts: (string | number)[] = [LEAD_IN_SECONDS];
  for (const sentence of spoken.sentences) parts.push(sentence, PAUSE_SECONDS);
  parts.push(ROOM_AFTER_SECONDS);
  const wav = spokenWav(rig.root, name, parts);
  await rig.running.helper.command('test.setCaptureFile', { path: wav.path, atNextStart: true });
  const watch = watchRuntime();
  const turnsBefore = turns.length;
  watch.runtime.talk('press');
  const heldMs = (wav.speechEndSeconds + spoken.silenceBeforeReleaseSeconds) * 1000;
  await new Promise((resolve) => setTimeout(resolve, heldMs));
  const statesAtRelease = watch.states.length;
  watch.runtime.talk('release');
  return { watch, statesAtRelease, turnsBefore };
}

beforeAll(async () => {
  await rig.start();
});

afterAll(async () => {
  await rig.close();
});

describe('a held sentence, with the real voice process', () => {
  it('a 40 s hold released after a pause becomes the request when whisper finishes, thinking until then', async () => {
    const { watch, statesAtRelease, turnsBefore } = await holdWhileSaying('long-hold', {
      sentences: LONG_SENTENCES,
      silenceBeforeReleaseSeconds: 3,
    });
    await waitFor(() => turns.length > turnsBefore, TRANSCRIPT_WAIT_MS, 'the held request');
    const statesBeforeTheTurn = watch.states.slice(statesAtRelease, -1);
    watch.stop();
    expect(turns.at(-1)?.text.toLowerCase()).toContain('legenda');
    expect(statesBeforeTheTurn).toContain('thinking');
    expect(statesBeforeTheTurn).not.toContain('idle');
  });

  it('a short hold still becomes the request', async () => {
    const { watch, turnsBefore } = await holdWhileSaying('short-hold', {
      sentences: [SHORT_SENTENCE],
      silenceBeforeReleaseSeconds: 0.5,
    });
    await waitFor(() => turns.length > turnsBefore, TRANSCRIPT_WAIT_MS, 'the held request');
    watch.stop();
    expect(turns.at(-1)?.text.toLowerCase()).toContain('frete');
  });
});
