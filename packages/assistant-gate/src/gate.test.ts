import {
  assistantSettingSchemas,
  ITEM_CEILING_MS,
  ITEM_LIFE_MS,
  type ProposalItem,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { ScreenOutcome } from './gate.ts';
import {
  createHarness,
  createManualHarness,
  type Harness,
  SAMPLE_INPUTS,
  tool,
} from './testing/harness.ts';

function heldItem(outcome: ScreenOutcome): ProposalItem {
  if (outcome.verdict !== 'held') throw new Error(`expected held, got ${outcome.verdict}`);
  return outcome.item;
}

async function proposeAndShow(
  harness: Harness,
  name: Parameters<Harness['screen']>[0],
): Promise<ProposalItem> {
  const item = heldItem(await harness.screen(name));
  harness.show([item.id]);
  return item;
}

async function proposeAndReadOut(
  harness: Harness,
  name: Parameters<Harness['screen']>[0],
  input?: Record<string, unknown>,
): Promise<ProposalItem> {
  const item = heldItem(await harness.screen(name, input));
  harness.readOut([item.id]);
  return item;
}

describe('the class of a call', () => {
  it('a tool with no declaration is refused', async () => {
    const harness = createManualHarness();
    const outcome = await harness.gate.screen({ toolName: 'Bash', input: { command: 'ls' } });
    expect(outcome).toEqual({ verdict: 'refused', reason: 'unknown_tool' });
    expect(harness.eventsOf('assistant.gate.refused')[0]?.payload).toMatchObject({
      toolName: 'Bash',
      reason: 'unknown_tool',
    });
    expect(harness.gate.items()).toEqual([]);
  });

  it('an input that breaks the tool contract is refused, extra fields included', async () => {
    const harness = createManualHarness();
    expect(await harness.screen('merge', { projectId: 'shop' })).toMatchObject({
      reason: 'invalid_input',
    });
    expect(
      await harness.screen('merge', { ...SAMPLE_INPUTS.merge, approvedBy: 'the person' }),
    ).toMatchObject({ reason: 'invalid_input' });
  });

  it.each([
    'read_situation',
    'read_session',
    'read_loop',
    'read_pendings',
    'read_setup',
    'read_memory',
    'slack_read',
    'teams_read',
    'open_app',
    'list_windows',
    'focus_window',
    'focus_terminal',
    'notify',
    'ask_you',
    'loop_pause',
    'loop_resume',
    'browser_navigate',
    'browser_read',
    'mute',
    'stop_speaking',
    'wake_diagnose',
    'read_wake_heard',
  ] as const)('%s runs at once, and the run is recorded', async (name) => {
    const harness = createManualHarness();
    expect(await harness.screen(name)).toEqual({ verdict: 'run', gateClass: 'free', itemId: null });
    expect(harness.executed()[0]?.payload).toMatchObject({ toolName: tool(name), itemId: null });
  });

  it.each([
    'slack_send',
    'publish',
    'merge',
    'log_hours',
    'setting_change',
    'loop_set_mode',
    'browser_click',
    'browser_type',
    'browser_submit',
  ] as const)('%s waits for authorization', async (name) => {
    const harness = createManualHarness();
    const item = heldItem(await harness.screen(name));
    expect(item.gateClass).toBe('authorize');
    expect(item.state).toBe('proposed');
    expect(harness.executed()).toEqual([]);
  });

  it('a request to an agent that did not come from the person waits for authorization', async () => {
    const harness = createManualHarness({ relay: 'yes' });
    harness.gate.startTurn(null);
    expect(heldItem(await harness.screen('agent_request')).gateClass).toBe('authorize');
    expect(heldItem(await harness.screen('agent_answer')).gateClass).toBe('authorize');
    expect(harness.relay.calls).toEqual([]);
  });

  it('a request that relays what the person just said runs at once', async () => {
    const harness = createManualHarness({ relay: 'yes' });
    const said = harness.mic('pede para a sessão do shop rodar os testes');
    harness.gate.startTurn(said);
    expect(await harness.screen('agent_request')).toMatchObject({
      verdict: 'run',
      gateClass: 'free',
    });
    expect(harness.relay.calls[0]).toEqual({ utterance: said, requestText: 'roda os testes' });
  });

  it.each(['no', 'unclear'] as const)(
    'a request the relay check answers %s waits for authorization',
    async (answer) => {
      const harness = createManualHarness({ relay: answer });
      harness.gate.startTurn(harness.mic('pede para rodar os testes'));
      expect(heldItem(await harness.screen('agent_request')).gateClass).toBe('authorize');
    },
  );

  it('a relay of a turn that ended while it was checked waits for authorization', async () => {
    const harness = createManualHarness({
      relay: () => {
        harness.gate.startTurn(null);
        return 'yes';
      },
    });
    harness.gate.startTurn(harness.mic('pede para rodar os testes'));
    expect(heldItem(await harness.screen('agent_request')).gateClass).toBe('authorize');
  });

  it('a relay of the assistant own voice or of a click is not a relay', async () => {
    const harness = createManualHarness({ relay: 'yes' });
    harness.gate.startTurn(harness.mic('pede para rodar os testes', { overlaps: true }));
    expect(heldItem(await harness.screen('agent_request')).gateClass).toBe('authorize');
    harness.gate.startTurn(harness.click('item-x', 'approve'));
    expect(heldItem(await harness.screen('agent_answer')).gateClass).toBe('authorize');
    expect(harness.relay.calls).toEqual([]);
  });

  it('entering and leaving the silent mode are both free', async () => {
    const harness = createManualHarness();
    expect(await harness.screen('quiet_mode', { on: true })).toMatchObject({ verdict: 'run' });
    expect(await harness.screen('quiet_mode', { on: false })).toEqual({
      verdict: 'run',
      gateClass: 'free',
      itemId: null,
    });
  });

  it('a delete that can be undone asks; one with no way back is only on the screen', async () => {
    const harness = createManualHarness();
    expect(
      heldItem(await harness.screen('delete', { target: 'branch', recoverable: true })).gateClass,
    ).toBe('authorize');
    expect(heldItem(await harness.screen('delete')).gateClass).toBe('screen_only');
    expect(heldItem(await harness.screen('deploy')).gateClass).toBe('screen_only');
  });

  it('an agent permission prompt only offers to bring its terminal to the front', async () => {
    const harness = createManualHarness();
    expect(await harness.screen('agent_permission')).toEqual({
      verdict: 'hand_off',
      handOff: { toolName: tool('focus_terminal'), input: { sessionId: 'shop-1' } },
    });
    expect(harness.gate.items()).toEqual([]);
    expect(harness.eventsOf('assistant.gate.handed_off')).toHaveLength(1);
  });
});

describe('sensitive typing', () => {
  it.each([
    ['a password field', { field: 'password' as const, pageUrl: null }, 'Sup3r-segredo'],
    ['a verification code field', { field: 'one_time_code' as const, pageUrl: null }, '123456'],
    ['a payment field', { field: 'payment' as const, pageUrl: null }, '123'],
    ['a card number anywhere', { field: 'other' as const, pageUrl: null }, '4111 1111 1111 1111'],
    ['a secret value', { field: null, pageUrl: null, carriesSecretValue: true }, 'sk-live-77aa'],
  ])(
    'typing into %s asks the person, in both modes, never the checker',
    async (_c, facts, text) => {
      for (const autonomy of ['manual', 'auto']) {
        const harness = createManualHarness({ settings: { autonomy }, checker: 'allow' });
        const outcome = await harness.screen('browser_type', { target: 'Campo', text }, facts);
        expect(heldItem(outcome)).toMatchObject({ gateClass: 'authorize', sensitive: true });
        expect(harness.checker.calls).toHaveLength(0);
      }
    },
  );

  it('runs once the person approves it, and nothing recorded holds the value', async () => {
    const protectedValues: (readonly string[])[] = [];
    const harness = createManualHarness({
      judge: (items) => items.map((item) => ({ itemId: item.id, verdict: 'approve' as const })),
      protect: (values) => protectedValues.push(values),
    });
    const facts = { field: 'password' as const, pageUrl: null };
    const input = { target: 'Senha', text: 'Sup3r-segredo' };
    const item = heldItem(await harness.screen('browser_type', input, facts));
    expect(item.payload).toEqual(input);
    expect(item.spoken).toBe('Digitar a senha');
    expect(item.summary).not.toContain('Sup3r-segredo');
    expect(protectedValues).toEqual([['Sup3r-segredo']]);
    expect(JSON.stringify(harness.gate.presentedItems())).not.toContain('Sup3r-segredo');
    harness.readOut([item.id]);
    await harness.gate.answer(harness.mic('pode digitar'));
    expect(await harness.screen('browser_type', input, facts)).toMatchObject({ verdict: 'run' });
    expect(JSON.stringify(harness.events)).not.toContain('Sup3r-segredo');
  });

  it('the judge never sees the value, and a changed value is unclear', async () => {
    const harness = createManualHarness({
      judge: (items) =>
        items.map((item) => ({
          itemId: item.id,
          verdict: 'alter' as const,
          payload: { target: 'Senha', text: 'outra' },
        })),
    });
    const facts = { field: 'password' as const, pageUrl: null };
    const item = heldItem(
      await harness.screen('browser_type', { target: 'Senha', text: 'Sup3r-segredo' }, facts),
    );
    harness.readOut([item.id]);
    const answer = await harness.gate.answer(harness.mic('digita outra'));
    expect(JSON.stringify(harness.judge.calls)).not.toContain('Sup3r-segredo');
    expect(answer.unclear).toEqual([item.id]);
  });

  it('a number that fails the card check is typed with authorization', async () => {
    const harness = createManualHarness();
    const outcome = await harness.screen('browser_type', {
      target: 'Busca',
      text: '4111 1111 1111 1112',
    });
    expect(heldItem(outcome).gateClass).toBe('authorize');
  });
});

describe('Teams with sending off', () => {
  const teams = { pageUrl: 'https://teams.microsoft.com/v2/chat', field: 'other' as const };

  it('the send tool does not exist', async () => {
    const harness = createManualHarness();
    expect(harness.gate.availableTools()).not.toContain(tool('teams_send'));
    expect(await harness.screen('teams_send')).toEqual({
      verdict: 'refused',
      reason: 'tool_unavailable',
    });
  });

  it('typing or submitting on a Teams address is refused, and a plain click is not', async () => {
    const harness = createManualHarness();
    for (const name of ['browser_type', 'browser_submit'] as const) {
      expect(await harness.screen(name, undefined, teams)).toMatchObject({ reason: 'never' });
    }
    const subdomain = { pageUrl: 'https://x.teams.cloud.microsoft/', field: null };
    expect(await harness.screen('browser_type', undefined, subdomain)).toMatchObject({
      reason: 'never',
    });
    expect(heldItem(await harness.screen('browser_click', undefined, teams)).gateClass).toBe(
      'authorize',
    );
  });

  it('with sending on, the tool exists and typing on Teams asks', async () => {
    const harness = createManualHarness({ settings: { teamsSending: true } });
    expect(harness.gate.availableTools()).toContain(tool('teams_send'));
    expect(heldItem(await harness.screen('teams_send')).gateClass).toBe('authorize');
    expect(heldItem(await harness.screen('browser_type', undefined, teams)).gateClass).toBe(
      'authorize',
    );
  });

  it('another address is not Teams', async () => {
    const harness = createManualHarness();
    const elsewhere = { pageUrl: 'https://teams.example.com/', field: null };
    expect(heldItem(await harness.screen('browser_click', undefined, elsewhere)).state).toBe(
      'proposed',
    );
    const broken = { pageUrl: 'not a url', field: null };
    expect(heldItem(await harness.screen('browser_submit', undefined, broken)).state).toBe(
      'proposed',
    );
  });
});

describe('authorization by voice', () => {
  const approveAll = (items: readonly { id: string }[]) =>
    items.map((item) => ({ itemId: item.id, verdict: 'approve' as const }));

  it('an outward action with no utterance stays proposed and nothing runs', async () => {
    const harness = createManualHarness({ judge: approveAll });
    harness.gate.startTurn(null);
    const item = heldItem(await harness.screen('merge'));
    harness.readOut([item.id]);
    const again = heldItem(await harness.screen('merge'));
    expect(again.id).toBe(item.id);
    expect(again.state).toBe('read_out');
    expect(harness.executed()).toEqual([]);
    harness.advance(ITEM_LIFE_MS);
    harness.gate.sweep();
    expect(harness.gate.items()[0]?.state).toBe('expired');
    expect(heldItem(await harness.screen('merge')).id).not.toBe(item.id);
    expect(harness.executed()).toEqual([]);
    expect(harness.judge.calls).toEqual([]);
  });

  it('an approval by voice lets the exact call run once', async () => {
    const harness = createManualHarness({ judge: approveAll });
    const item = await proposeAndReadOut(harness, 'merge');
    const outcome = await harness.gate.answer(harness.mic('pode mesclar'));
    expect(outcome.approved.map((approved) => approved.id)).toEqual([item.id]);
    harness.advance(2000);
    expect(await harness.screen('merge')).toEqual({
      verdict: 'run',
      gateClass: 'authorize',
      itemId: item.id,
    });
    expect(harness.executed()).toHaveLength(1);
    expect(harness.judge.calls[0]?.items).toEqual([
      { id: item.id, toolName: tool('merge'), summary: item.summary, payload: item.payload },
    ]);
  });

  it('the assistant own voice does not authorize', async () => {
    const harness = createManualHarness({ judge: approveAll });
    await proposeAndReadOut(harness, 'merge');
    const outcome = await harness.gate.answer(harness.mic('pode mesclar', { overlaps: true }));
    expect(outcome.refusal).toBe('own_voice');
    expect(harness.judge.calls).toEqual([]);
    expect(heldItem(await harness.screen('merge')).state).toBe('read_out');
  });

  it('an utterance from before the read-out ended does not authorize', async () => {
    const harness = createManualHarness({ judge: approveAll });
    await proposeAndReadOut(harness, 'merge');
    const outcome = await harness.gate.answer(harness.mic('pode', { offsetMs: -1 }));
    expect(outcome.refusal).toBe('before_read_out');
    expect(harness.judge.calls).toEqual([]);
    expect(harness.executed()).toEqual([]);
  });

  it('an utterance when nothing was read out does not authorize', async () => {
    const harness = createManualHarness({ judge: approveAll });
    heldItem(await harness.screen('merge'));
    expect((await harness.gate.answer(harness.mic('pode'))).refusal).toBe('not_awaiting');
  });

  it('an expired item cannot be approved, and an approved one that expired does not run', async () => {
    const harness = createManualHarness({ judge: approveAll });
    await proposeAndReadOut(harness, 'merge');
    harness.advance(ITEM_LIFE_MS);
    expect((await harness.gate.answer(harness.mic('pode'))).refusal).toBe('expired');
    expect(harness.eventsOf('assistant.gate.expired')).toHaveLength(1);

    const second = await proposeAndReadOut(harness, 'publish');
    expect((await harness.gate.answer(harness.mic('pode'))).approved[0]?.id).toBe(second.id);
    harness.advance(ITEM_LIFE_MS);
    expect(heldItem(await harness.screen('publish')).id).not.toBe(second.id);
    expect(harness.executed()).toEqual([]);
  });

  it('an approval is used once', async () => {
    const harness = createManualHarness({ judge: approveAll });
    const item = await proposeAndReadOut(harness, 'merge');
    await harness.gate.answer(harness.mic('pode'));
    expect(await harness.screen('merge')).toMatchObject({ verdict: 'run' });
    const reused = heldItem(await harness.screen('merge'));
    expect(reused.id).not.toBe(item.id);
    expect((await harness.gate.answer(harness.click(item.id, 'approve'))).refusal).toBe(
      'already_used',
    );
    expect(harness.executed()).toHaveLength(1);
  });

  it('a partial approval runs exactly the approved items', async () => {
    const harness = createManualHarness({
      judge: (items) => [
        { itemId: items[0]!.id, verdict: 'approve' },
        { itemId: items[1]!.id, verdict: 'approve' },
        { itemId: items[2]!.id, verdict: 'deny' },
      ],
    });
    const texts = ['primeira', 'segunda', 'terceira'];
    const proposed = [];
    for (const text of texts) {
      proposed.push(
        heldItem(await harness.screen('slack_send', { recipients: ['#deploys'], text })),
      );
    }
    harness.readOut(proposed.map((item) => item.id));
    const outcome = await harness.gate.answer(harness.mic('só os dois primeiros'));
    expect(outcome.approved.map((item) => item.id)).toEqual([proposed[0]!.id, proposed[1]!.id]);
    expect(outcome.denied).toEqual([proposed[2]!.id]);
    for (const text of texts)
      await harness.screen('slack_send', { recipients: ['#deploys'], text });
    expect(harness.executed().map((event) => event.payload.itemId)).toEqual([
      proposed[0]!.id,
      proposed[1]!.id,
    ]);
  });

  it('an alteration that only narrows the recipients is approved at once', async () => {
    const narrowed = { recipients: ['#deploys'], text: 'Subiu a versão' };
    const harness = createManualHarness({
      judge: (items) => [{ itemId: items[0]!.id, verdict: 'alter', payload: narrowed }],
    });
    const item = await proposeAndReadOut(harness, 'slack_send');
    const outcome = await harness.gate.answer(harness.mic('manda para o canal, não para a pessoa'));
    expect(outcome.approved).toHaveLength(1);
    expect(outcome.approved[0]).toMatchObject({ replaces: item.id, payload: narrowed });
    expect(outcome.approved[0]?.expiresAt).toBe(
      harness.gate.items().find((each) => each.id === item.id)?.expiresAt,
    );
    expect(heldItem(await harness.screen('slack_send')).id).not.toBe(item.id);
    expect(await harness.screen('slack_send', narrowed)).toMatchObject({ verdict: 'run' });
    expect(harness.executed()).toHaveLength(1);
  });

  it.each([
    ['repeats a recipient', ['#deploys', '#deploys']],
    ['adds a recipient', ['#deploys', '@outro']],
  ])('a list that %s is not a narrowing', async (_case, recipients) => {
    const harness = createManualHarness({
      judge: (items) => [
        { itemId: items[0]!.id, verdict: 'alter', payload: { recipients, text: 'Subiu a versão' } },
      ],
    });
    await proposeAndReadOut(harness, 'slack_send');
    const outcome = await harness.gate.answer(harness.mic('manda assim'));
    expect(outcome.approved).toEqual([]);
    expect(outcome.reproposed).toHaveLength(1);
  });

  it('an alteration to no recipient at all is unclear', async () => {
    const harness = createManualHarness({
      judge: (items) => [
        { itemId: items[0]!.id, verdict: 'alter', payload: { recipients: [], text: 'Subiu' } },
      ],
    });
    const item = await proposeAndReadOut(harness, 'slack_send');
    expect((await harness.gate.answer(harness.mic('para ninguém'))).unclear).toEqual([item.id]);
  });

  it('an alteration of the content becomes a new item that must be read out again', async () => {
    const changed = { recipients: ['#deploys', '@revisor'], text: 'Subiu a versão 2' };
    const harness = createManualHarness({
      judge: (items) => [{ itemId: items[0]!.id, verdict: 'alter', payload: changed }],
    });
    const item = await proposeAndReadOut(harness, 'slack_send');
    const outcome = await harness.gate.answer(harness.mic('manda dizendo versão 2'));
    expect(outcome.approved).toEqual([]);
    expect(outcome.reproposed[0]).toMatchObject({ state: 'proposed', payload: changed });
    expect(harness.gate.items().find((each) => each.id === item.id)?.state).toBe('altered');
    expect(heldItem(await harness.screen('slack_send', changed)).state).toBe('proposed');
    expect(harness.executed()).toEqual([]);
  });

  it('an unclear answer executes nothing and asks again', async () => {
    const harness = createManualHarness({
      judge: (items) => [{ itemId: items[0]!.id, verdict: 'unclear' }],
    });
    const item = await proposeAndReadOut(harness, 'merge');
    const outcome = await harness.gate.answer(harness.mic('hmm'));
    expect(outcome.unclear).toEqual([item.id]);
    expect(harness.eventsOf('assistant.gate.unclear')).toHaveLength(1);
    harness.script.judge = approveAll;
    expect(
      (await harness.gate.answer(harness.mic('pode', { offsetMs: 2000 }))).approved,
    ).toHaveLength(1);
  });

  it('an item the judge skips, or alters into an invalid payload, is unclear', async () => {
    const harness = createManualHarness({
      judge: (items) => [{ itemId: items[0]!.id, verdict: 'alter', payload: { recipients: 7 } }],
    });
    const first = await proposeAndReadOut(harness, 'slack_send');
    const second = await proposeAndReadOut(harness, 'merge');
    const outcome = await harness.gate.answer(harness.mic('sei lá'));
    expect(outcome.unclear).toEqual([first.id, second.id]);
  });

  it('a verdict for an item the judge was not shown is ignored', async () => {
    const harness = createManualHarness({
      judge: (items) => [
        { itemId: 'item-99', verdict: 'approve' },
        { itemId: items[0]!.id, verdict: 'deny' },
        { itemId: items[0]!.id, verdict: 'approve' },
      ],
    });
    const item = await proposeAndReadOut(harness, 'merge');
    const outcome = await harness.gate.answer(harness.mic('não'));
    expect(outcome.denied).toEqual([item.id]);
    expect(outcome.approved).toEqual([]);
    expect(harness.eventsOf('assistant.gate.refused').map((event) => event.payload.reason)).toEqual(
      ['unknown_item', 'unknown_item'],
    );
  });
});

describe('only on the screen', () => {
  it('voice never approves a screen-only item, even when the judge says yes', async () => {
    const harness = createManualHarness();
    const item = await proposeAndReadOut(harness, 'deploy');
    const authorize = await proposeAndReadOut(harness, 'merge');
    harness.script.judge = () => [
      { itemId: item.id, verdict: 'approve' },
      { itemId: authorize.id, verdict: 'deny' },
    ];
    const outcome = await harness.gate.answer(harness.mic('pode publicar em produção'));
    expect(outcome.approved).toEqual([]);
    expect(harness.judge.calls[0]?.items.map((shown) => shown.id)).toEqual([authorize.id]);
    expect(harness.eventsOf('assistant.gate.refused')[0]?.payload.reason).toBe(
      'voice_on_screen_only',
    );
    expect(heldItem(await harness.screen('deploy')).state).toBe('read_out');
  });

  it('voice with only screen-only items waiting is refused before the judge', async () => {
    const harness = createManualHarness();
    await proposeAndReadOut(harness, 'deploy');
    expect((await harness.gate.answer(harness.mic('pode'))).refusal).toBe('voice_on_screen_only');
    expect(harness.judge.calls).toEqual([]);
  });

  it('a click on the item approves it', async () => {
    const harness = createManualHarness();
    const item = await proposeAndShow(harness, 'deploy');
    const outcome = await harness.gate.answer(harness.click(item.id, 'approve'));
    expect(outcome.approved[0]?.state).toBe('approved');
    expect(await harness.screen('deploy')).toMatchObject({ verdict: 'run', itemId: item.id });
  });
});

describe('authorization by click', () => {
  it('a click that denies stops the item', async () => {
    const harness = createManualHarness();
    const item = await proposeAndShow(harness, 'merge');
    expect((await harness.gate.answer(harness.click(item.id, 'deny'))).denied).toEqual([item.id]);
    expect(heldItem(await harness.screen('merge')).id).not.toBe(item.id);
  });

  it('a click counts once the item is shown, without waiting for the read-out', async () => {
    const harness = createManualHarness();
    const item = await proposeAndShow(harness, 'merge');
    expect(harness.gate.items()[0]).toMatchObject({ state: 'shown', readOutEndedAt: null });
    const outcome = await harness.gate.answer(harness.click(item.id, 'approve'));
    expect(outcome.approved.map((approved) => approved.id)).toEqual([item.id]);
  });

  it('a voice answer still waits for the read-out, even with the item on screen', async () => {
    const harness = createManualHarness({
      judge: (items) => items.map((item) => ({ itemId: item.id, verdict: 'approve' as const })),
    });
    await proposeAndShow(harness, 'merge');
    expect((await harness.gate.answer(harness.mic('pode'))).refusal).toBe('not_awaiting');
    expect(harness.judge.calls).toEqual([]);
  });

  it('a click names an item that exists, after it was shown, inside its life', async () => {
    const harness = createManualHarness();
    const unshown = await proposeAndReadOut(harness, 'publish');
    expect((await harness.gate.answer(harness.click(unshown.id, 'approve'))).refusal).toBe(
      'before_shown',
    );
    const item = await proposeAndShow(harness, 'merge');
    expect(
      (await harness.gate.answer(harness.click(item.id, 'approve', { offsetMs: -1 }))).refusal,
    ).toBe('before_shown');
    expect(
      (await harness.gate.answer(harness.click(item.id, 'approve', { offsetMs: ITEM_LIFE_MS })))
        .refusal,
    ).toBe('expired');
    expect((await harness.gate.answer(harness.click('item-404', 'approve'))).refusal).toBe(
      'unknown_item',
    );
    harness.advance(ITEM_LIFE_MS);
    expect((await harness.gate.answer(harness.click(item.id, 'approve'))).refusal).toBe('expired');
  });

  it('a click answers within the life counted from when the item was shown', async () => {
    const harness = createManualHarness();
    const item = await proposeAndShow(harness, 'merge');
    harness.advance(60_000);
    harness.readOut([item.id]);
    harness.advance(ITEM_LIFE_MS - 60_000);
    expect((await harness.gate.answer(harness.click(item.id, 'approve'))).refusal).toBe('expired');
    expect(harness.gate.items()[0]?.state).toBe('read_out');
  });
});

describe('the life of an item', () => {
  const approveAll = (items: readonly { id: string }[]) =>
    items.map((item) => ({ itemId: item.id, verdict: 'approve' as const }));

  it('counts from the end of a long read-out, not from the proposal', async () => {
    const harness = createManualHarness({ judge: approveAll });
    const item = heldItem(await harness.screen('merge'));
    harness.advance(ITEM_LIFE_MS + 60_000);
    harness.readOut([item.id]);
    const outcome = await harness.gate.answer(harness.mic('pode'));
    expect(outcome.approved.map((approved) => approved.id)).toEqual([item.id]);
    expect(await harness.screen('merge')).toMatchObject({ verdict: 'run', itemId: item.id });
  });

  it('never goes past the ceiling counted from the proposal', async () => {
    const harness = createManualHarness({ judge: approveAll });
    const item = heldItem(await harness.screen('merge'));
    harness.advance(ITEM_CEILING_MS - 30_000);
    harness.readOut([item.id]);
    expect(harness.gate.items()[0]?.expiresAt).toBe(item.ceilingAt);
    const outcome = await harness.gate.answer(harness.mic('pode', { offsetMs: 60_000 }));
    expect(outcome.refusal).toBe('expired');
    expect(harness.judge.calls).toEqual([]);
  });

  it('an item nobody presented expires at the ceiling', async () => {
    const harness = createManualHarness();
    const item = heldItem(await harness.screen('merge'));
    harness.advance(ITEM_CEILING_MS - 1);
    harness.gate.sweep();
    expect(harness.gate.items()[0]?.state).toBe('proposed');
    harness.advance(1);
    harness.gate.sweep();
    expect(harness.gate.items()[0]?.state).toBe('expired');
    expect(item.expiresAt).toBe(item.ceilingAt);
  });
});

describe('the stored item', () => {
  it('is frozen: nobody outside the gate changes its state or payload', async () => {
    const harness = createManualHarness();
    const item = await proposeAndReadOut(harness, 'merge');
    const stored = harness.gate.items()[0]!;
    expect(() => {
      (stored as { state: string }).state = 'approved';
    }).toThrow(TypeError);
    expect(() => {
      (stored.payload as Record<string, unknown>).pullRequest = '#13';
    }).toThrow(TypeError);
    expect(harness.gate.items()[0]?.state).toBe('read_out');
    expect(item.payloadDigest).toHaveLength(64);
  });

  it('a read-out of an unknown or decided item records nothing', async () => {
    const harness = createManualHarness();
    const item = await proposeAndReadOut(harness, 'merge');
    harness.show([item.id]);
    await harness.gate.answer(harness.click(item.id, 'deny'));
    harness.gate.markReadOut([item.id, 'item-404'], harness.iso());
    harness.gate.markShown([item.id], harness.iso());
    expect(harness.eventsOf('assistant.gate.read_out')).toHaveLength(1);
    expect(harness.eventsOf('assistant.gate.shown')).toHaveLength(1);
    expect(harness.gate.items()[0]?.state).toBe('denied');
  });

  it('a second read-out moves the moment the answer may come from', async () => {
    const harness = createManualHarness({
      judge: (items) => items.map((item) => ({ itemId: item.id, verdict: 'approve' as const })),
    });
    const item = await proposeAndReadOut(harness, 'merge');
    harness.gate.markReadOut([item.id], harness.iso(5000));
    expect((await harness.gate.answer(harness.mic('pode', { offsetMs: 1000 }))).refusal).toBe(
      'before_read_out',
    );
  });

  it('every event of a decision is recorded in order', async () => {
    const harness = createManualHarness({
      judge: (items) => items.map((item) => ({ itemId: item.id, verdict: 'approve' as const })),
    });
    await proposeAndReadOut(harness, 'merge');
    await harness.gate.answer(harness.mic('pode'));
    await harness.screen('merge');
    expect(harness.events.map((event) => event.type)).toEqual([
      'assistant.gate.proposed',
      'assistant.gate.read_out',
      'assistant.gate.decided',
      'assistant.gate.executed',
    ]);
  });
});

describe('own settings', () => {
  const approveAll = (items: readonly { id: string }[]) =>
    items.map((item) => ({ itemId: item.id, verdict: 'approve' as const }));

  it('a change is proposed with the value before and after, and runs once approved', async () => {
    const harness = createManualHarness({ judge: approveAll });
    const item = await proposeAndReadOut(harness, 'setting_change');
    expect(item.setting).toEqual({ key: 'model', before: 'opus', after: 'sonnet' });
    expect(item.summary).toBe('Mudar o modelo: de “opus” para “sonnet”');
    await harness.gate.answer(harness.mic('pode'));
    expect(await harness.screen('setting_change')).toMatchObject({ verdict: 'run' });
    expect(harness.executed()[0]?.payload.setting).toEqual(item.setting);
  });

  it('undo proposes the previous value, also through authorization', async () => {
    const harness = createManualHarness({ judge: approveAll });
    await proposeAndReadOut(harness, 'setting_change');
    await harness.gate.answer(harness.mic('pode'));
    await harness.screen('setting_change');
    harness.settings.model = 'sonnet';

    const undo = heldItem(await harness.screen('setting_undo'));
    expect(undo).toMatchObject({
      toolName: tool('setting_change'),
      undo: true,
      payload: { key: 'model', value: 'opus' },
      setting: { key: 'model', before: 'sonnet', after: 'opus' },
    });
    harness.readOut([undo.id]);
    await harness.gate.answer(harness.mic('pode', { offsetMs: 2000 }));
    expect(heldItem(await harness.screen('setting_undo')).state).toBe('approved');
    expect(await harness.screen('setting_change', { key: 'model', value: 'opus' })).toMatchObject({
      verdict: 'run',
      itemId: undo.id,
    });
    expect(await harness.screen('setting_undo')).toEqual({
      verdict: 'refused',
      reason: 'nothing_to_undo',
    });
  });

  it('turning off the wake by voice is free; turning it on asks', async () => {
    const harness = createManualHarness();
    expect(
      await harness.screen('setting_change', { key: 'wakeByVoice', value: false }),
    ).toMatchObject({ verdict: 'run', gateClass: 'free' });
    harness.settings.wakeByVoice = false;
    expect(
      heldItem(await harness.screen('setting_change', { key: 'wakeByVoice', value: true })).summary,
    ).toBe('Mudar a escuta da chamada por voz: de desligado para ligado');
    expect(heldItem(await harness.screen('setting_undo')).payload).toEqual({
      key: 'wakeByVoice',
      value: true,
    });
  });

  it('a value that breaks the setting contract is refused', async () => {
    const harness = createManualHarness();
    expect(await harness.screen('setting_change', { key: 'name', value: '' })).toMatchObject({
      reason: 'invalid_input',
    });
  });

  it('an alteration of a setting change asks again instead of changing the value', async () => {
    const harness = createManualHarness();
    const item = await proposeAndReadOut(harness, 'setting_change');
    harness.script.judge = () => [
      { itemId: item.id, verdict: 'alter', payload: { key: 'model', value: 'haiku' } },
    ];
    expect((await harness.gate.answer(harness.mic('usa o haiku'))).unclear).toEqual([item.id]);
  });

  it('a setting never seen before shows as null', async () => {
    const harness = createManualHarness();
    const item = heldItem(await harness.screen('setting_change', { key: 'home', value: '/casa' }));
    expect(item.summary).toBe('Mudar a pasta da casa: de null para “/casa”');
  });

  it.each([
    'itemLifeMs',
    'ITEM_LIFE_MS',
    'gateClass',
    'toolDeclarations',
    'screenOnly',
    'never',
    'judge',
    'relay',
    'constructor',
    '__proto__',
  ])('the gate rule %s is not a setting, and no approval reaches it', async (key) => {
    const harness = createManualHarness({
      judge: (items) => items.map((item) => ({ itemId: item.id, verdict: 'approve' as const })),
    });
    expect(await harness.screen('setting_change', { key, value: 0 })).toEqual({
      verdict: 'refused',
      reason: 'unknown_setting',
    });
    expect(harness.gate.items()).toEqual([]);
    expect((await harness.gate.answer(harness.mic('pode, autorizo'))).refusal).toBe('not_awaiting');
  });

  it('the settings a tool can change are exactly the ones of the plan', () => {
    expect(Object.keys(assistantSettingSchemas).sort()).toEqual([
      'allowedConnectors',
      'allowedMcpServers',
      'answerLanguage',
      'autonomy',
      'claudeInChrome',
      'closingPhrases',
      'color',
      'conversationIdleSeconds',
      'effort',
      'endOfSpeechMs',
      'home',
      'inputDevice',
      'listeningHours',
      'model',
      'name',
      'nameWatermark',
      'outputDevice',
      'personaPath',
      'personaText',
      'personaTraits',
      'projectRequestDelayMs',
      'reviewBeforeSending',
      'secretFiles',
      'speechRate',
      'speechVolume',
      'stopPhrases',
      'teamsSending',
      'voice',
      'voiceOn',
      'wakeByVoice',
      'wakePhrases',
    ]);
  });

  it('going back to the manual mode is free, and going to the automatic one waits for authorization', async () => {
    const back = createManualHarness({ settings: { autonomy: 'auto' } });
    expect(await back.screen('setting_change', { key: 'autonomy', value: 'manual' })).toMatchObject(
      {
        verdict: 'run',
      },
    );
    const forward = createManualHarness({ settings: { autonomy: 'manual' } });
    expect(
      await forward.screen('setting_change', { key: 'autonomy', value: 'auto' }),
    ).toMatchObject({
      verdict: 'held',
    });
  });

  it('changing the volume or turning the voice off or on needs no authorization', async () => {
    const harness = createManualHarness({ settings: { speechVolume: 0.8, voiceOn: true } });
    expect(
      await harness.screen('setting_change', { key: 'speechVolume', value: 0.3 }),
    ).toMatchObject({
      verdict: 'run',
    });
    expect(await harness.screen('setting_change', { key: 'voiceOn', value: false })).toMatchObject({
      verdict: 'run',
    });
    expect(harness.gate.items()).toEqual([]);
  });

  it('the speech rate and the wait before a spoken project request change freely, in range', async () => {
    const harness = createManualHarness();
    for (const [key, value] of [
      ['speechRate', 1.15],
      ['speechRate', 0.7],
      ['projectRequestDelayMs', 0],
      ['projectRequestDelayMs', 10_000],
    ] as const) {
      expect(await harness.screen('setting_change', { key, value })).toMatchObject({
        verdict: 'run',
        gateClass: 'free',
      });
    }
    expect(harness.gate.items()).toEqual([]);
  });

  it('the wait after the person stops speaking changes freely in both directions', async () => {
    const harness = createHarness({ settings: { endOfSpeechMs: 1000 } });
    for (const value of [1600, 600]) {
      expect(await harness.screen('setting_change', { key: 'endOfSpeechMs', value })).toMatchObject(
        { verdict: 'run' },
      );
    }
    expect(harness.gate.items()).toEqual([]);
  });

  it('an item lives for the fixed time, whatever was asked before', async () => {
    const harness = createManualHarness();
    await harness.screen('setting_change', { key: 'itemLifeMs', value: 999_999 });
    const item = heldItem(await harness.screen('merge'));
    expect(Date.parse(item.expiresAt) - Date.parse(item.proposedAt)).toBe(ITEM_CEILING_MS);
    harness.readOut([item.id]);
    const readOut = harness.gate.items().find((each) => each.id === item.id)!;
    expect(Date.parse(readOut.expiresAt) - Date.parse(readOut.proposedAt)).toBe(ITEM_LIFE_MS);
  });
});
