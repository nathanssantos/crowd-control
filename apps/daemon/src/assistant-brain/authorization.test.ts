import {
  createAssistantGate,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
  type ScreenOutcome,
} from '@crowd-control/assistant-gate';
import type { MicrophoneUtterance } from '@crowd-control/assistant-runtime';
import { assistantToolId, type JudgeVerdict } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createAuthorizationFlow, noticeOf } from './authorization.ts';
import { counter } from '../testing.ts';

const START = Date.parse('2026-11-28T12:00:00.000Z');

function setup(verdict: JudgeVerdict['verdict'] = 'approve') {
  let clock = START;
  const nextId = counter();
  const judge = createScriptedJudge((items) =>
    items.map((each) => ({ itemId: each.id, verdict }) as JudgeVerdict),
  );
  const gate = createAssistantGate({
    judge,
    relay: createScriptedRelay(() => 'no'),
    checker: createScriptedChecker(() => 'ask'),
    settings: { read: () => undefined },
    record: () => undefined,
    now: () => new Date(clock),
    newId: () => `item-${String(nextId())}`,
  });
  const notices: string[] = [];
  const flow = createAuthorizationFlow({
    gate,
    now: () => new Date(clock),
    newId: () => `click-${String(nextId())}`,
    serviceTurn: (notice) => notices.push(notice),
  });
  const merge = (): Promise<ScreenOutcome> =>
    gate.screen({
      toolName: assistantToolId('merge'),
      input: { projectId: 'shop', pullRequest: '#12' },
    });
  const mic = (text: string, overlaps = false): MicrophoneUtterance => ({
    id: `u-${String(nextId())}`,
    source: 'microphone',
    text,
    capturedAt: new Date(clock + 500).toISOString(),
    overlapsAssistantSpeech: overlaps,
  });
  const readOut = () => {
    flow.statusChanged('speaking');
    flow.statusChanged('waiting');
  };
  return {
    gate,
    flow,
    judge,
    notices,
    merge,
    mic,
    readOut,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe('the authorization flow in the service', () => {
  it('a held item is read out when the turn that announced it ends', async () => {
    const { gate, flow, merge } = setup();
    await merge();
    flow.statusChanged('thinking');
    expect(gate.items()[0]?.state).toBe('proposed');
    flow.statusChanged('speaking');
    flow.statusChanged('waiting');
    expect(gate.items()[0]?.state).toBe('read_out');
    flow.statusChanged('idle');
    expect(gate.items()[0]?.state).toBe('read_out');
  });

  it('an utterance from the microphone reaches the judge, and the turn carries the decision', async () => {
    const { flow, judge, merge, mic, readOut, advance } = setup();
    await merge();
    readOut();
    advance(1000);
    const said = mic('pode mesclar');
    expect(flow.takeUtterance(said)).toBe(false);
    expect(flow.utteranceFor('pode mesclar')).toEqual(said);
    const notice = await flow.noticeFor(said);
    expect(judge.calls[0]?.utterance).toEqual(said);
    expect(notice).toContain('A pessoa autorizou o item item-1');
    expect(notice).toContain('Chame agora mcp__assistant__merge com exatamente');
    expect(await flow.noticeFor(said)).toBeNull();
  });

  it('a request joined from two pieces said in a row maps back to the microphone, with the words joined', () => {
    const { flow, mic } = setup();
    const first = mic('abre o relatório');
    const second = mic('do mês passado');
    flow.takeUtterance(first);
    flow.takeUtterance(second);
    expect(flow.utteranceFor('abre o relatório do mês passado')).toEqual({
      ...second,
      text: 'abre o relatório do mês passado',
      capturedAt: first.capturedAt,
    });
    expect(flow.utteranceFor('relatório do mês')).toBeNull();
  });

  it('the assistant own voice does not reach the judge', async () => {
    const { flow, judge, merge, mic, readOut, advance } = setup();
    await merge();
    readOut();
    advance(1000);
    const echo = mic('pode mesclar', true);
    flow.takeUtterance(echo);
    expect(await flow.noticeFor(echo)).toBeNull();
    expect(judge.calls).toEqual([]);
  });

  it('with nothing read out, an utterance is an ordinary request', async () => {
    const { flow, judge, mic } = setup();
    const said = mic('como estão os projetos?');
    flow.takeUtterance(said);
    expect(await flow.noticeFor(said)).toBeNull();
    expect(judge.calls).toEqual([]);
  });

  it('a click on a shown item approves it, and the brain is told to call again', async () => {
    const { flow, gate, merge, notices, advance } = setup();
    const held = await merge();
    const id = held.verdict === 'held' ? held.item.id : '';
    flow.shown(id);
    advance(1000);
    const outcome = await flow.click(id, 'approve');
    expect(outcome.approved.map((each) => each.id)).toEqual([id]);
    expect(notices[0]).toContain(`A pessoa autorizou o item ${id}`);
    expect(await merge()).toMatchObject({ verdict: 'run', itemId: id });
    expect(gate.items()[0]?.state).toBe('executed');
  });

  it('a click that the gate refuses tells the brain nothing', async () => {
    const { flow, merge, notices } = setup();
    const held = await merge();
    const id = held.verdict === 'held' ? held.item.id : '';
    expect((await flow.click(id, 'approve')).refusal).toBe('before_shown');
    expect(notices).toEqual([]);
  });

  it('waits for you while an item is proposed, shown or read out', async () => {
    const { flow, merge } = setup();
    expect(flow.waitsForYou()).toBe(false);
    await merge();
    expect(flow.waitsForYou()).toBe(true);
  });

  it('keeps only the last utterances it heard', () => {
    const { flow, mic } = setup();
    const first = mic('primeira');
    flow.takeUtterance(first);
    for (let index = 0; index < 8; index += 1) flow.takeUtterance(mic(`outra ${String(index)}`));
    expect(flow.utteranceFor('primeira')).toBeNull();
  });
});

describe('what the brain is told about a decision', () => {
  const summary = { id: 'item-1', summary: 'Mesclar #12' };

  it('a denial, a change and an unclear answer each become one line', () => {
    const notice = noticeOf(
      {
        refusal: null,
        approved: [],
        denied: ['item-1'],
        reproposed: [{ summary: 'Mandar outra coisa' } as never],
        unclear: ['item-9'],
      },
      [summary as never],
    );
    expect(notice?.split('\n')).toEqual([
      'A pessoa negou: Mesclar #12. Não faça.',
      'A pessoa mudou o pedido. A versão nova espera ser lida de novo: Mandar outra coisa.',
      'Não ficou claro o que a pessoa decidiu sobre: item-9. Pergunte de novo.',
    ]);
  });

  it('a refused answer or an empty one says nothing', () => {
    const empty = { refusal: null, approved: [], denied: [], reproposed: [], unclear: [] };
    expect(noticeOf(empty, [])).toBeNull();
    expect(noticeOf({ ...empty, refusal: 'own_voice' }, [])).toBeNull();
  });
});
