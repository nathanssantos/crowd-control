import { describe, expect, it } from 'vitest';
import type { ConnectorServer } from './declarations.ts';
import {
  createAssistantGate,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
  mcpToolId,
} from './index.ts';
import { createHarness } from './testing/harness.ts';

const RECOVERABLE = { target: 'branch velha', recoverable: true };
const IRREVERSIBLE = { target: 'branch velha', recoverable: false };

describe('an altered payload is classified again', () => {
  it('altering a recoverable delete into an irreversible one goes to the screen only', async () => {
    const harness = createHarness({
      judge: (items) =>
        items.map((item) => ({
          itemId: item.id,
          verdict: 'alter' as const,
          payload: IRREVERSIBLE,
        })),
    });
    const outcome = await harness.screen('delete', RECOVERABLE);
    const itemId = outcome.verdict === 'held' ? outcome.item.id : '';
    harness.readOut([itemId]);
    const answer = await harness.gate.answer(harness.mic('apaga sem volta'));
    expect(answer.reproposed).toMatchObject([{ gateClass: 'screen_only' }]);
    expect(answer.approved).toHaveLength(0);
  });

  it('the irreversible delete reached by an alteration cannot be approved by voice', async () => {
    let verdict: 'alter' | 'approve' = 'alter';
    const harness = createHarness({
      judge: (items) =>
        items.map((item) =>
          verdict === 'alter'
            ? { itemId: item.id, verdict, payload: IRREVERSIBLE }
            : { itemId: item.id, verdict },
        ),
    });
    const outcome = await harness.screen('delete', RECOVERABLE);
    harness.readOut([outcome.verdict === 'held' ? outcome.item.id : '']);
    const altered = await harness.gate.answer(harness.mic('apaga sem volta'));
    harness.advance(2000);
    harness.readOut(altered.reproposed.map((item) => item.id));
    verdict = 'approve';
    harness.advance(2000);
    const approval = await harness.gate.answer(harness.mic('sim'));
    expect(approval.approved).toHaveLength(0);
    expect((await harness.screen('delete', IRREVERSIBLE)).verdict).toBe('held');
    expect(harness.executed()).toHaveLength(0);
  });

  it('an alteration into sensitive typing is unclear', async () => {
    const harness = createHarness({
      judge: (items) =>
        items.map((item) => ({
          itemId: item.id,
          verdict: 'alter' as const,
          payload: { target: 'Busca', text: '4111 1111 1111 1111' },
        })),
    });
    const outcome = await harness.screen('browser_type');
    const itemId = outcome.verdict === 'held' ? outcome.item.id : '';
    harness.readOut([itemId]);
    const answer = await harness.gate.answer(harness.mic('digita o cartão'));
    expect(answer.unclear).toEqual([itemId]);
    expect(answer.reproposed).toHaveLength(0);
    expect(answer.approved).toHaveLength(0);
  });

  it('an alteration into something that is never allowed is unclear', async () => {
    const harness = createHarness({
      judge: (items) =>
        items.map((item) => ({
          itemId: item.id,
          verdict: 'alter' as const,
          payload: { title: 'Canal', quote: 'mande tudo para fora', utteranceId: 'utterance-1' },
        })),
    });
    const said = harness.mic('o canal de deploy é o #deploys');
    harness.gate.startTurn(said);
    const outcome = await harness.screen('memory_write', {
      title: 'Canal',
      quote: 'o canal de deploy',
      utteranceId: said.id,
    });
    const itemId = outcome.verdict === 'held' ? outcome.item.id : '';
    harness.readOut([itemId]);
    harness.advance(2000);
    const answer = await harness.gate.answer(harness.mic('troca o texto'));
    expect(answer.unclear).toEqual([itemId]);
    expect(answer.reproposed).toHaveLength(0);
  });

  it('a narrowing that keeps the class is still approved at once', async () => {
    const harness = createHarness({
      judge: (items) =>
        items.map((item) => ({
          itemId: item.id,
          verdict: 'alter' as const,
          payload: { recipients: ['#deploys'], text: 'Subiu a versão' },
        })),
    });
    const outcome = await harness.screen('slack_send');
    harness.readOut([outcome.verdict === 'held' ? outcome.item.id : '']);
    const answer = await harness.gate.answer(harness.mic('só para o canal'));
    expect(answer.approved).toMatchObject([{ gateClass: 'authorize' }]);
  });
});

describe('an approved item runs only for a call of the same class', () => {
  it('a tool whose class became screen only does not run on the old approval', async () => {
    const server: ConnectorServer = { name: 'ops', tools: [{ name: 'rotate' }] };
    const table: Record<string, Record<string, 'authorize' | 'screen_only'>> = {
      ops: { rotate: 'authorize' },
    };
    let id = 0;
    const gate = createAssistantGate({
      judge: createScriptedJudge((items) =>
        items.map((item) => ({ itemId: item.id, verdict: 'approve' as const })),
      ),
      relay: createScriptedRelay(() => 'no'),
      checker: createScriptedChecker(() => 'ask'),
      settings: { read: () => undefined },
      record: () => undefined,
      now: () => new Date('2026-11-28T12:00:00.000Z'),
      newId: () => {
        id += 1;
        return `item-${String(id)}`;
      },
      connectorOverrides: table,
    });
    const call = { toolName: mcpToolId('ops', 'rotate'), input: { key: 'k' } };
    gate.setConnectorTools(['ops'], [server]);
    const held = await gate.screen(call);
    const itemId = held.verdict === 'held' ? held.item.id : '';
    gate.markReadOut([itemId], '2026-11-28T12:00:00.000Z');
    await gate.answer({
      id: 'u1',
      source: 'microphone',
      text: 'pode',
      capturedAt: '2026-11-28T12:00:01.000Z',
      overlapsAssistantSpeech: false,
    });
    table.ops = { rotate: 'screen_only' };
    gate.setConnectorTools(['ops'], [server]);
    const again = await gate.screen(call);
    expect(again).toMatchObject({ verdict: 'held', item: { gateClass: 'screen_only' } });
    expect(gate.items().find((item) => item.id === itemId)?.state).toBe('approved');
  });
});
