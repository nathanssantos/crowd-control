import { describe, expect, it } from 'vitest';
import {
  type BrowserTarget,
  type CallFacts,
  isOutwardControl,
  projectSecretsIn,
  OUTWARD_CONTROL_WORDS,
  SENSITIVE_FIELD_WORDS,
  sensitiveKindOf,
} from './declarations.ts';
import type { ScreenOutcome } from './index.ts';
import { createHarness } from './testing/harness.ts';

const PAGE = 'https://the-internet.herokuapp.com/login';
const TEAMS = 'https://teams.microsoft.com/v2/';
const USERNAME: BrowserTarget = { role: 'textbox', name: 'Username', type: 'text' };
const PASSWORD: BrowserTarget = { role: 'textbox', name: 'Password', type: 'password' };

function chrome(name: string): string {
  return `mcp__claude-in-chrome__${name}`;
}

function seen(targets: (BrowserTarget | null)[], pageUrl: string | null = PAGE): CallFacts {
  return { pageUrl, field: null, seen: { targets } };
}

function classOf(outcome: ScreenOutcome): string {
  if (outcome.verdict === 'run') return outcome.gateClass;
  if (outcome.verdict === 'held')
    return outcome.item.sensitive ? 'sensitive' : outcome.item.gateClass;
  if (outcome.verdict === 'refused') return outcome.reason;
  return outcome.verdict;
}

async function screened(
  name: string,
  input: Record<string, unknown>,
  facts: CallFacts,
  settings: Record<string, unknown> = { autonomy: 'auto' },
): Promise<string> {
  const harness = createHarness({ settings, checker: 'allow' });
  return classOf(await harness.gate.screen({ toolName: chrome(name), input }, facts));
}

const TYPE = { action: 'type', text: 'hello', tabId: 1 };

describe('typing needs a known target', () => {
  it.each([
    ['an unknown target', [null]],
    ['no target at all', []],
    ['one unknown among known ones', [USERNAME, null]],
  ])('typing with %s is refused, in both modes', async (_case, targets) => {
    for (const autonomy of ['auto', 'manual']) {
      expect(await screened('computer', TYPE, seen(targets), { autonomy })).toBe('blind_typing');
    }
  });

  it('a printable key with an unknown target is refused too, and a control key is not', async () => {
    const blind = seen([null]);
    expect(await screened('computer', { action: 'key', text: 'a', tabId: 1 }, blind)).toBe(
      'blind_typing',
    );
    expect(await screened('computer', { action: 'key', text: 'Enter', tabId: 1 }, blind)).toBe(
      'free',
    );
  });

  it('typing into a known ordinary field on a known page goes to the checker', async () => {
    expect(await screened('computer', TYPE, seen([USERNAME]))).toBe('checked');
  });

  it('with Teams sending off, typing on a page whose address is unknown is refused', async () => {
    expect(await screened('computer', TYPE, seen([USERNAME], null))).toBe('unknown_page');
    expect(
      await screened('computer', TYPE, seen([USERNAME], null), {
        autonomy: 'auto',
        teamsSending: true,
      }),
    ).toBe('checked');
  });

  it('a click on a page whose address is unknown stays free', async () => {
    const click = { action: 'left_click', ref: 'ref_2', tabId: 1 };
    expect(await screened('computer', click, seen([USERNAME], null))).toBe('free');
  });

  it('a batch refuses typing whose target the batch itself leaves unknown', async () => {
    const input = {
      actions: [
        { name: 'computer', input: { action: 'left_click', ref: 'ref_2', tabId: 1 } },
        { name: 'computer', input: TYPE },
      ],
    };
    const facts: CallFacts = { ...seen([USERNAME]), members: [seen([USERNAME]), seen([null])] };
    expect(await screened('browser_batch', input, facts)).toBe('blind_typing');
  });
});

describe('a sensitive field asks the person, in both modes', () => {
  it.each([
    ['a password type', PASSWORD, 'Digitar a senha no campo “Password”'],
    [
      'a code by name',
      { role: 'textbox', name: 'Código de verificação', type: 'text' },
      'Digitar o código no campo “Código de verificação”',
    ],
    [
      'a card by name',
      { role: 'textbox', name: 'Número do cartão', type: 'text' },
      'Digitar o dado de pagamento no campo “Número do cartão”',
    ],
  ])('%s', async (_case, target, spoken) => {
    for (const autonomy of ['auto', 'manual']) {
      const harness = createHarness({ settings: { autonomy }, checker: 'allow' });
      const outcome = await harness.gate.screen(
        { toolName: chrome('computer'), input: { action: 'type', text: 'abc', tabId: 1 } },
        seen([target]),
      );
      expect(outcome).toMatchObject({ verdict: 'held', item: { sensitive: true, spoken } });
      expect(harness.checker.calls).toHaveLength(0);
    }
  });

  it.each(Object.entries(SENSITIVE_FIELD_WORDS))('the word %s makes a field %s', (word, kind) => {
    expect(sensitiveKindOf({ role: 'textbox', name: `Seu ${word}`, type: null })).toBe(kind);
  });

  it.each(['Username', 'Busca', 'E-mail', 'Barcode reader', 'Nome do cartaz'])(
    '%s is an ordinary field',
    (name) => {
      expect(sensitiveKindOf({ role: 'textbox', name, type: 'text' })).toBeNull();
    },
  );

  it('a password type is sensitive whatever its name', () => {
    expect(sensitiveKindOf({ role: 'textbox', name: 'Chave', type: 'password' })).toBe('password');
  });

  it('accents and case do not hide a sensitive word', () => {
    expect(sensitiveKindOf({ role: 'textbox', name: 'SENHA', type: null })).toBe('password');
    expect(sensitiveKindOf({ role: 'textbox', name: 'Cartão', type: null })).toBe('payment');
  });
});

describe('clicks with facts', () => {
  const button = (name: string, type: string | null = null): BrowserTarget => ({
    role: 'button',
    name,
    type,
  });
  const clickByRef = { action: 'left_click', ref: 'ref_4', tabId: 1 };

  it.each(['Send', 'Enviar', 'Comprar agora', 'Pay', 'Excluir conta', 'Confirmar pagamento'])(
    'a click on the button %s goes to the checker in automatic mode',
    async (name) => {
      expect(await screened('computer', clickByRef, seen([button(name)]))).toBe('checked');
    },
  );

  it('a submit with an outward name counts as a button', async () => {
    const submit: BrowserTarget = { role: 'generic', name: 'Publicar', type: 'submit' };
    expect(await screened('computer', clickByRef, seen([submit]))).toBe('checked');
  });

  it.each([
    ['an ordinary button', button('Abrir menu')],
    ['a link named like an outward word', { role: 'link', name: 'Delete', type: null }],
    ['a submit with no name', button('', 'submit')],
  ])('a click on %s stays free', async (_case, target) => {
    expect(await screened('computer', clickByRef, seen([target]))).toBe('free');
  });

  it('a click by coordinate has no facts and stays free', async () => {
    const byCoordinate = { action: 'left_click', coordinate: [10, 20], tabId: 1 };
    expect(await screened('computer', byCoordinate, seen([null]))).toBe('free');
  });

  it('with Teams sending off, a send click on Teams is refused and a plain click runs', async () => {
    expect(await screened('computer', clickByRef, seen([button('Send')], TEAMS))).toBe('never');
    expect(await screened('computer', clickByRef, seen([button('Chat')], TEAMS))).toBe('free');
    expect(await screened('computer', TYPE, seen([USERNAME], TEAMS))).toBe('never');
  });

  it.each([...OUTWARD_CONTROL_WORDS])('%s is an outward word', (word) => {
    expect(isOutwardControl(button(word))).toBe(true);
  });
});

describe('a secret of a project, typed without being read', () => {
  const field: BrowserTarget = { role: 'textbox', name: 'Token', type: 'text' };
  const input = { action: 'type', text: '{{secret:shop:API_KEY}}', tabId: 1 };

  it('asks the person in both modes and says which key goes in which field', async () => {
    for (const autonomy of ['auto', 'manual']) {
      const harness = createHarness({ settings: { autonomy }, checker: 'allow' });
      const outcome = await harness.gate.screen(
        { toolName: chrome('computer'), input },
        seen([field]),
      );
      expect(outcome).toMatchObject({
        verdict: 'held',
        item: {
          sensitive: true,
          spoken: 'Digitar o segredo API KEY do projeto shop no campo “Token”',
          payload: input,
        },
      });
      expect(harness.checker.calls).toHaveLength(0);
    }
  });

  it('finds every placeholder in a text, and nothing that only looks like one', () => {
    expect(projectSecretsIn('a {{secret:shop:API_KEY}} b {{secret:blog:DB.URL}}')).toEqual([
      { project: 'shop', key: 'API_KEY' },
      { project: 'blog', key: 'DB.URL' },
    ]);
    expect(projectSecretsIn('{{secret:shop}} {secret:a:B} {{secret::B}}')).toEqual([]);
  });
});
