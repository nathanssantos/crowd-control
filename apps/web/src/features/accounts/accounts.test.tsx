import { emptyWorkspace, type UsageLimit } from '@crowd-control/core';
import {
  type Account,
  type AccountResponse,
  DEFAULT_ACCOUNT,
  type DomainEvent,
} from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { sizesOfControls } from '../../testing/controlSizes.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { AccountInUse } from './AccountInUse.tsx';
import { AccountsDialog } from './AccountsDialog.tsx';
import {
  accountChangeSentence,
  accountLabel,
  allExhaustedSentence,
  availabilityWord,
  identityLine,
  limitSentence,
} from './accountWords.ts';

const MS_PER_MINUTE = 1000 * 60; // 60 s

function fromNow(minutes: number): string {
  return new Date(Date.now() + minutes * MS_PER_MINUTE).toISOString();
}

function limit(overrides: Partial<UsageLimit> = {}): UsageLimit {
  return {
    limitType: 'five_hour',
    status: 'allowed',
    utilization: 0.4,
    resetsAt: fromNow(90),
    usingOverage: false,
    observedAt: fromNow(-1),
    ...overrides,
  };
}

const PERSONAL: Account = {
  id: 'acc-2',
  label: 'Pessoal',
  configDirectory: '/home/dev/accounts/acc-2',
  enabled: true,
  allowedProjectIds: null,
  identity: {
    organization: null,
    plan: 'max',
    email: 'p•••@home.test',
    authentication: 'claude.ai',
    checkedAt: fromNow(-5),
  },
};

const MACHINE: Account = {
  ...DEFAULT_ACCOUNT,
  identity: {
    organization: 'Shop Inc',
    plan: 'team',
    email: 'd•••@shop.test',
    authentication: 'claude.ai',
    checkedAt: fromNow(-5),
  },
};

describe('words of an account', () => {
  it('the account of the machine has a name of its own, and a missing one says it was removed', () => {
    expect(accountLabel(DEFAULT_ACCOUNT)).toBe('Conta desta máquina');
    expect(accountLabel(PERSONAL)).toBe('Pessoal');
    expect(accountLabel(undefined)).toBe('uma conta removida');
  });

  it('the identity is plan, organization and e-mail, skipping what is missing', () => {
    expect(identityLine(MACHINE)).toBe('team · Shop Inc · d•••@shop.test');
    expect(identityLine(PERSONAL)).toBe('max · p•••@home.test');
    expect(identityLine(DEFAULT_ACCOUNT)).toBe('Ninguém entrou nesta conta ainda');
  });

  it('the room of an account comes from its readings, and no reading says so', () => {
    const now = Date.now();
    expect(availabilityWord([], now, 0.9)).toBe('unread');
    expect(availabilityWord([limit()], now, 0.9)).toBe('available');
    expect(availabilityWord([limit({ utilization: 0.93 })], now, 0.9)).toBe('near_limit');
    expect(availabilityWord([limit({ utilization: 0.93 })], now, 0.95)).toBe('available');
    expect(availabilityWord([limit({ status: 'rejected' })], now, 0.9)).toBe('exhausted');
  });

  it('a reading says the window, how much was used and when it comes back', () => {
    expect(limitSentence(limit({ utilization: 0.93 }))).toMatch(
      /^Sessão de 5 h: 93% usada · volta às \d{2}:\d{2}$/,
    );
    expect(limitSentence(limit({ limitType: 'seven_day', utilization: 0.4 }))).toMatch(
      /^Semana: 40% usada · volta \S+ às \d{2}:\d{2}$/,
    );
    expect(limitSentence(limit({ limitType: 'seven_day_opus', label: 'Opus' }))).toMatch(
      /^Semana \(Opus\): 40% usada/,
    );
    expect(limitSentence(limit({ status: 'rejected' }))).toMatch(
      /^Limite atingido · volta às \d{2}:\d{2}$/,
    );
    expect(limitSentence(limit({ usingOverage: true }))).toBe('Gastando créditos de uso');
    expect(limitSentence(limit({ utilization: null, resetsAt: null }))).toBe('Sessão de 5 h');
  });

  it('a change of account says where the session went and why', () => {
    const accounts = { default: MACHINE, 'acc-2': PERSONAL };
    const change = {
      accountId: 'acc-2',
      previousAccountId: 'default',
      limitType: 'five_hour',
      resetsAt: fromNow(60),
    };
    expect(accountChangeSentence({ ...change, reason: 'limit_reached' }, accounts)).toMatch(
      /^O painel passou esta sessão para a conta Pessoal: a conta Conta desta máquina atingiu o limite da sessão, que volta às \d{2}:\d{2}\.$/,
    );
    expect(
      accountChangeSentence({ ...change, reason: 'near_limit', limitType: 'seven_day' }, accounts),
    ).toMatch(/está perto do limite da semana, que volta às \d{2}:\d{2}\.$/);
    expect(
      accountChangeSentence(
        { ...change, reason: 'limit_reached', limitType: 'weird', resetsAt: null },
        accounts,
      ),
    ).toBe(
      'O painel passou esta sessão para a conta Pessoal: a conta Conta desta máquina atingiu o limite de uso.',
    );
    expect(accountChangeSentence({ ...change, reason: 'preferred_back' }, accounts)).toBe(
      'A sessão voltou para a conta Pessoal, que tem folga de novo.',
    );
    expect(accountChangeSentence({ ...change, reason: 'not_available' }, accounts)).toBe(
      'O painel passou esta sessão para a conta Pessoal: a conta Conta desta máquina não pode mais trabalhar neste projeto.',
    );
    expect(
      accountChangeSentence({ ...change, reason: 'not_available' }, { 'acc-2': PERSONAL }),
    ).toContain('a conta uma conta removida não pode mais');
  });

  it('every account at its limit says when the first comes back, when it is known', () => {
    expect(allExhaustedSentence(fromNow(30))).toMatch(
      /^Todas as contas estão no limite\. A primeira volta às \d{2}:\d{2}\.$/,
    );
    expect(allExhaustedSentence('')).toBe('Todas as contas estão no limite.');
  });
});

function saved(account: Account): DomainEvent {
  return { type: 'account.saved', payload: { account } };
}

function renderDialog(events: DomainEvent[] = [], overrides: Partial<ApiClient> = {}) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes([...shopStarted, ...events])) store.getState().applyEvent(event);
  const checkAccount = vi.fn<ApiClient['checkAccount']>((accountId) => {
    const account = store.getState().workspace.accounts[accountId] ?? DEFAULT_ACCOUNT;
    return Promise.resolve({ account, loginCommand: null });
  });
  const onClose = vi.fn<() => void>();
  renderWithPanel(<AccountsDialog onClose={onClose} />, {
    store,
    client: fakeClient({ checkAccount, ...overrides }),
  });
  const apply = (event: DomainEvent, id: number) => {
    const [envelope] = envelopes([event], id);
    if (envelope) store.getState().applyEvent(envelope);
  };
  return { store, checkAccount, onClose, apply, user: userEvent.setup() };
}

function rows(): HTMLElement[] {
  return within(screen.getByRole('list', { name: 'Ordem de uso' })).getAllByRole('listitem');
}

function rowOf(label: string): HTMLElement {
  const row = rows().find((candidate) =>
    within(candidate).queryByRole('button', { name: `Conferir ${label}` }),
  );
  if (!row) throw new Error(`no row for ${label}`);
  return row;
}

const TWO_ACCOUNTS: DomainEvent[] = [
  saved(MACHINE),
  saved(PERSONAL),
  {
    type: 'account.usage_read',
    payload: {
      accountId: 'default',
      windows: [
        { limitType: 'five_hour', label: null, utilization: 0.93, resetsAt: fromNow(70) },
        { limitType: 'seven_day', label: null, utilization: 0.4, resetsAt: fromNow(60 * 50) },
      ],
    },
  },
];

describe('accounts dialog', () => {
  it('opens named "Contas do Claude", says how the order works and shows the two cautions', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: 'Contas do Claude' });
    expect(dialog).toHaveTextContent(
      'A primeira conta da lista trabalha enquanto tem folga. Perto do limite da sessão, ou com o limite da semana atingido, o painel passa as sessões para a seguinte, sozinho.',
    );
    expect(dialog).toHaveTextContent(
      'O código dos projetos em que uma conta trabalha passa por ela. Numa conta pessoal, confira a opção de treino da conta e a regra da sua empresa.',
    );
    expect(dialog).toHaveTextContent(
      'Os termos do Claude não tratam da troca de conta ao atingir um limite. Ligar a troca automática é uma decisão sua.',
    );
  });

  it('on opening it checks every account, so who is signed in is fresh', async () => {
    const { checkAccount } = renderDialog(TWO_ACCOUNTS);
    await waitFor(() => {
      expect(checkAccount).toHaveBeenCalledTimes(2);
    });
    expect(checkAccount.mock.calls.map(([id]) => id)).toEqual(['default', 'acc-2']);
  });

  it('lists the accounts in the order of use, with who is in, the room and the readings', () => {
    renderDialog(TWO_ACCOUNTS);
    const [machine, personal] = rows();
    expect(machine).toHaveTextContent('Conta desta máquina');
    expect(machine).toHaveTextContent('team · Shop Inc · d•••@shop.test');
    expect(machine).toHaveTextContent('Perto do limite');
    expect(machine).toHaveTextContent(/Sessão de 5 h: 93% usada · volta às \d{2}:\d{2}/);
    expect(machine).toHaveTextContent(/Semana: 40% usada · volta \S+ às \d{2}:\d{2}/);
    expect(personal).toHaveTextContent('Pessoal');
    expect(personal).toHaveTextContent('max · p•••@home.test');
    expect(personal).toHaveTextContent('Sem leitura ainda');
  });

  it('a reading that says neither how much nor until when is left out', () => {
    renderDialog([
      saved(MACHINE),
      {
        type: 'usage.rate_limited',
        payload: {
          sessionId: 's1',
          status: 'allowed_warning',
          resetsAt: null,
          accountId: 'default',
        },
      },
    ]);
    expect(rowOf('Conta desta máquina')).not.toHaveTextContent('Limite de uso');
  });

  it('an account nobody signed in to says so', () => {
    renderDialog([saved({ ...PERSONAL, identity: null })]);
    expect(rowOf('Pessoal')).toHaveTextContent('Ninguém entrou nesta conta ainda');
  });

  it('the arrows change the order, and the ends cannot go further', async () => {
    const orderAccounts = vi.fn<ApiClient['orderAccounts']>().mockResolvedValue([]);
    const { user } = renderDialog(TWO_ACCOUNTS, { orderAccounts });
    expect(screen.getByRole('button', { name: 'Subir Conta desta máquina' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descer Pessoal' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Subir Pessoal' }));
    expect(orderAccounts).toHaveBeenCalledWith(['acc-2', 'default']);
  });

  it('the switch of an account turns it off, and a refusal of the service is shown on its row', async () => {
    const updateAccount = vi
      .fn<ApiClient['updateAccount']>()
      .mockRejectedValue(new ApiError(400, 'last_account', 'One account must stay on.'));
    const { user } = renderDialog(TWO_ACCOUNTS, { updateAccount });
    await user.click(screen.getByRole('switch', { name: 'Usar Pessoal' }));
    expect(updateAccount).toHaveBeenCalledWith('acc-2', { enabled: false });
    expect(await within(rowOf('Pessoal')).findByText('One account must stay on.')).toBeVisible();
    expect(
      within(rowOf('Conta desta máquina')).queryByText('One account must stay on.'),
    ).toBeNull();
  });

  it('the machine account cannot be removed, and another asks first with the focus on cancel', async () => {
    const removeAccount = vi.fn<ApiClient['removeAccount']>().mockResolvedValue(undefined);
    const { user } = renderDialog(TWO_ACCOUNTS, { removeAccount });
    expect(screen.queryByRole('button', { name: 'Remover Conta desta máquina' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Remover Pessoal' }));
    const confirm = screen.getByRole('dialog', { name: 'Remover a conta' });
    expect(confirm).toHaveTextContent(
      'Remover a conta Pessoal? O login feito nela é apagado. As suas skills e conversas ficam.',
    );
    expect(within(confirm).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    expect(removeAccount).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Remover' }));
    expect(removeAccount).toHaveBeenCalledWith('acc-2');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Remover a conta' })).toBeNull();
    });
  });

  it('a removal the service refuses shows why and keeps the question open', async () => {
    const removeAccount = vi
      .fn<ApiClient['removeAccount']>()
      .mockRejectedValue(new ApiError(400, 'account_busy', 'A session is working on it.'));
    const { user } = renderDialog(TWO_ACCOUNTS, { removeAccount });
    await user.click(screen.getByRole('button', { name: 'Remover Pessoal' }));
    const confirm = screen.getByRole('dialog', { name: 'Remover a conta' });
    await user.click(within(confirm).getByRole('button', { name: 'Remover' }));
    expect(await within(confirm).findByText('A session is working on it.')).toBeVisible();
  });

  it('an account works in every project, or only in the ones marked', async () => {
    const updateAccount = vi.fn<ApiClient['updateAccount']>().mockResolvedValue(PERSONAL);
    const { apply, user } = renderDialog(TWO_ACCOUNTS, { updateAccount });
    await user.click(
      screen.getByRole('button', { name: 'Projetos em que Pessoal pode trabalhar' }),
    );
    const every = within(rowOf('Pessoal')).getByRole('checkbox', { name: 'Todos os projetos' });
    expect(every).toBeChecked();
    await user.click(every);
    expect(updateAccount).toHaveBeenLastCalledWith('acc-2', { allowedProjectIds: ['p1'] });
    apply(saved({ ...PERSONAL, allowedProjectIds: ['p1'] }), 60);
    const shop = await within(rowOf('Pessoal')).findByRole('checkbox', { name: 'Shop' });
    expect(shop).toBeChecked();
    await user.click(shop);
    expect(updateAccount).toHaveBeenLastCalledWith('acc-2', { allowedProjectIds: [] });
  });

  it('an account can be renamed, and an unchanged or empty name saves nothing', async () => {
    const updateAccount = vi.fn<ApiClient['updateAccount']>().mockResolvedValue(PERSONAL);
    const { user } = renderDialog(TWO_ACCOUNTS, { updateAccount });
    await user.click(
      screen.getByRole('button', { name: 'Projetos em que Pessoal pode trabalhar' }),
    );
    const name = within(rowOf('Pessoal')).getByRole('textbox', { name: 'Nome de Pessoal' });
    const save = within(rowOf('Pessoal')).getByRole('button', { name: 'Gravar o nome' });
    expect(sizesOfControls([name, save])).toEqual(['md']);
    expect(within(rowOf('Pessoal')).getByRole('button', { name: 'Gravar o nome' })).toBeDisabled();
    await user.clear(name);
    await user.type(name, '  Casa  {Enter}');
    expect(updateAccount).toHaveBeenCalledWith('acc-2', { label: 'Casa' });
  });
});

describe('adding an account and signing in to it', () => {
  const fresh: Account = { ...PERSONAL, id: 'acc-3', label: 'Casa', identity: null };
  const command = 'CLAUDE_CONFIG_DIR=/home/dev/accounts/acc-3 claude';

  function adding(overrides: Partial<ApiClient> = {}) {
    const addAccount = vi
      .fn<ApiClient['addAccount']>()
      .mockResolvedValue({ account: fresh, loginCommand: command });
    const rendered = renderDialog([], { addAccount, ...overrides });
    return { ...rendered, addAccount };
  }

  async function add(rendered: ReturnType<typeof adding>) {
    await rendered.user.type(screen.getByRole('textbox', { name: 'Nome da conta' }), 'Casa');
    await rendered.user.click(screen.getByRole('button', { name: 'Adicionar conta' }));
    rendered.apply(saved(fresh), 70);
    return screen.findByRole('region', { name: 'Como entrar na conta Casa' });
  }

  it('the button waits for a name', () => {
    adding();
    expect(screen.getByRole('button', { name: 'Adicionar conta' })).toBeDisabled();
  });

  it('a new account brings the four steps to sign in, with the command and the two notes', async () => {
    const rendered = adding();
    const steps = await add(rendered);
    expect(rendered.addAccount).toHaveBeenCalledWith('Casa');
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Abra um terminal.',
      expect.stringContaining(`Rode este comando:${command}`),
      'O Claude Code abre e pede o login. Entre com a conta Casa.',
      'Feche o Claude Code e clique em Conferir Casa.',
    ]);
    expect(steps).toHaveTextContent('O painel não vê nem guarda a senha ou o token desta conta.');
    expect(steps).toHaveTextContent(
      'Servidores MCP adicionados no seu usuário precisam ser adicionados de novo nesta conta.',
    );
    expect(screen.getByRole('textbox', { name: 'Nome da conta' })).toHaveValue('');
  });

  it('the command goes to the clipboard inside the click, before anything is awaited', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => new Promise(() => undefined));
    const rendered = adding();
    const steps = await add(rendered);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    within(steps).getByRole('button', { name: 'Copiar comando' }).click();
    expect(writeText).toHaveBeenCalledWith(command);
    vi.unstubAllGlobals();
  });

  it('a copy that worked says so, and one that failed says how to copy by hand', async () => {
    const rendered = adding();
    const steps = await add(rendered);
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } });
    await rendered.user.click(within(steps).getByRole('button', { name: 'Copiar comando' }));
    expect(await within(steps).findByText('Comando copiado.')).toBeVisible();
    vi.stubGlobal('navigator', {
      clipboard: { writeText: () => Promise.reject(new Error('denied')) },
    });
    await rendered.user.click(within(steps).getByRole('button', { name: 'Copiar comando' }));
    expect(
      await within(steps).findByText('Não deu para copiar. Selecione o comando e copie.'),
    ).toBeVisible();
    vi.unstubAllGlobals();
  });

  it('checking an account nobody signed in to brings the steps back, and a sign-in takes them away', async () => {
    const signedIn: Account = { ...fresh, identity: PERSONAL.identity };
    const checkAccount = vi
      .fn<ApiClient['checkAccount']>()
      .mockImplementation((accountId): Promise<AccountResponse> =>
        Promise.resolve({
          account: accountId === 'acc-3' ? fresh : DEFAULT_ACCOUNT,
          loginCommand: accountId === 'acc-3' ? command : null,
        }),
      );
    const { apply, user } = renderDialog([saved(fresh)], { checkAccount });
    expect(await screen.findByRole('region', { name: 'Como entrar na conta Casa' })).toBeVisible();
    checkAccount.mockResolvedValue({ account: signedIn, loginCommand: null });
    await user.click(screen.getByRole('button', { name: 'Conferir Casa' }));
    apply(saved(signedIn), 80);
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Como entrar na conta Casa' })).toBeNull();
    });
    expect(rowOf('Casa')).toHaveTextContent('max · p•••@home.test');
  });

  it('the sign-in can also happen in the terminal of the panel, and the dialog leaves the way', async () => {
    const rendered = adding();
    const steps = await add(rendered);
    const link = within(steps).getByRole('link', {
      name: 'Ou entre pelo terminal do painel, na configuração da máquina',
    });
    expect(link).toHaveAttribute('href', '/setup');
    await rendered.user.click(link);
    expect(rendered.onClose).toHaveBeenCalledTimes(1);
  });

  it('an account the service refuses to add shows why', async () => {
    const addAccount = vi
      .fn<ApiClient['addAccount']>()
      .mockRejectedValue(new ApiError(400, 'invalid', 'This name is taken.'));
    const { user } = renderDialog([], { addAccount });
    await user.type(screen.getByRole('textbox', { name: 'Nome da conta' }), 'Casa');
    await user.click(screen.getByRole('button', { name: 'Adicionar conta' }));
    expect(await screen.findByText('This name is taken.')).toBeVisible();
  });
});

describe('switching of accounts', () => {
  it('is on by default at 90%, and both controls save the pair', async () => {
    const updateSettings = vi.fn<ApiClient['updateSettings']>().mockResolvedValue({
      ...emptyWorkspace().settings,
    });
    const { user } = renderDialog([], { updateSettings });
    expect(screen.getByRole('switch', { name: 'Trocar de conta sozinho' })).toBeChecked();
    const threshold = screen.getByRole('combobox', {
      name: 'Trocar quando a sessão de 5 h passar de',
    });
    expect(threshold).toHaveTextContent('90%');
    await user.click(threshold);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '75%',
      '80%',
      '85%',
      '90%',
      '95%',
    ]);
    await user.click(screen.getByRole('option', { name: '80%' }));
    expect(updateSettings).toHaveBeenCalledWith({
      accountSwitching: { automatic: true, sessionThreshold: 0.8 },
    });
  });

  it('turned off, it saves that and the threshold cannot be chosen', async () => {
    const updateSettings = vi.fn<ApiClient['updateSettings']>().mockResolvedValue({
      ...emptyWorkspace().settings,
    });
    const { apply, store, user } = renderDialog([], { updateSettings });
    await user.click(screen.getByRole('switch', { name: 'Trocar de conta sozinho' }));
    expect(updateSettings).toHaveBeenCalledWith({
      accountSwitching: { automatic: false, sessionThreshold: 0.9 },
    });
    apply(
      {
        type: 'workspace.settings_changed',
        payload: {
          settings: {
            ...store.getState().workspace.settings,
            accountSwitching: { automatic: false, sessionThreshold: 0.9 },
          },
        },
      },
      90,
    );
    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: 'Trocar quando a sessão de 5 h passar de' }),
      ).toBeDisabled();
    });
  });
});

describe('account in use, at the foot of the sidebar', () => {
  const READ_NOW = 0;

  function renderFoot(
    events: DomainEvent[],
    {
      minutesAgo = READ_NOW,
      client = fakeClient(),
    }: { minutesAgo?: number; client?: ApiClient } = {},
  ) {
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    const at = fromNow(-minutesAgo);
    for (const event of envelopes([...shopStarted, ...events])) {
      store.getState().applyEvent({ ...event, at });
    }
    const onOpen = vi.fn<() => void>();
    renderWithPanel(<AccountInUse onOpen={onOpen} />, { store, client });
    return { onOpen, user: userEvent.setup(), store };
  }

  function read(
    windows: { limitType: string; label?: string; utilization: number }[],
  ): DomainEvent {
    return {
      type: 'account.usage_read',
      payload: {
        accountId: 'default',
        windows: windows.map((window) => ({
          limitType: window.limitType,
          label: window.label ?? null,
          utilization: window.utilization,
          resetsAt: fromNow(window.limitType === 'five_hour' ? 70 : 60 * 50),
        })),
      },
    };
  }

  const WORKING_ON_THE_MACHINE_ACCOUNT: DomainEvent[] = [
    {
      type: 'session.account_changed',
      payload: {
        sessionId: 's1',
        accountId: 'default',
        previousAccountId: null,
        reason: 'started',
        limitType: null,
        resetsAt: null,
      },
    },
    { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
  ];

  const WITH_ROOM: DomainEvent[] = [
    saved(MACHINE),
    saved(PERSONAL),
    read([
      { limitType: 'five_hour', utilization: 0.42 },
      { limitType: 'seven_day', utilization: 0.18 },
    ]),
  ];

  it('names the first account with room, with its plan, who is in and each window used', () => {
    renderFoot(WITH_ROOM);
    const foot = screen.getByRole('button', { name: 'Conta em uso: Conta desta máquina · team' });
    expect(foot).toHaveTextContent('Conta desta máquina · team');
    expect(foot).toHaveTextContent('d•••@shop.test');
    expect(within(foot).getByRole('progressbar', { name: 'Sessão de 5 h' })).toHaveAttribute(
      'aria-valuenow',
      '42',
    );
    expect(within(foot).getByRole('progressbar', { name: 'Semana' })).toHaveAttribute(
      'aria-valuenow',
      '18',
    );
    expect(foot).toHaveTextContent('42%');
    expect(foot).toHaveTextContent('18%');
  });

  it('is named by the title it shows, and described by who is in and each window used', () => {
    renderFoot(WITH_ROOM);
    const foot = screen.getByRole('button', { name: /^Conta em uso:/ });
    expect(foot).toHaveAccessibleName('Conta em uso: Conta desta máquina · team');
    expect(foot).toHaveAccessibleDescription(/^d•••@shop\.test Sessão de 5 h\s*42%/);
    expect(foot).toHaveAccessibleDescription(/Semana\s*18%/);
  });

  it('each window says when it comes back, the week with its day', () => {
    renderFoot(WITH_ROOM);
    const foot = screen.getByRole('button', { name: 'Conta em uso: Conta desta máquina · team' });
    expect(foot).toHaveTextContent(/volta às \d{2}:\d{2}/);
    expect(foot).toHaveTextContent(/volta [a-zç]+\.? às \d{2}:\d{2}/);
  });

  it('a week that counts one model alone is named after it', () => {
    renderFoot([
      saved(MACHINE),
      read([
        { limitType: 'seven_day', utilization: 0.18 },
        { limitType: 'model:Opus', label: 'Opus', utilization: 0.64 },
        { limitType: 'seven_day_sonnet', utilization: 0.07 },
      ]),
    ]);
    const foot = screen.getByRole('button', { name: /^Conta em uso:/ });
    expect(within(foot).getByRole('progressbar', { name: 'Semana (Opus)' })).toHaveAttribute(
      'aria-valuenow',
      '64',
    );
    expect(within(foot).getByRole('progressbar', { name: 'Semana (sonnet)' })).toHaveAttribute(
      'aria-valuenow',
      '7',
    );
    expect(within(foot).getAllByRole('progressbar')).toHaveLength(3);
  });

  it('only the windows the account reported get a row', () => {
    renderFoot([saved(MACHINE), read([{ limitType: 'seven_day', utilization: 0.18 }])]);
    const foot = screen.getByRole('button', { name: /^Conta em uso:/ });
    expect(within(foot).getAllByRole('progressbar')).toHaveLength(1);
    expect(foot).not.toHaveTextContent('Sessão de 5 h');
  });

  it('a session window past the threshold says it is near the limit, and a week never does', () => {
    renderFoot([
      saved(MACHINE),
      read([
        { limitType: 'five_hour', utilization: 0.93 },
        { limitType: 'seven_day', utilization: 0.95 },
      ]),
      ...WORKING_ON_THE_MACHINE_ACCOUNT,
    ]);
    const foot = screen.getByRole('button', { name: /^Conta em uso:/ });
    expect(within(foot).getAllByText('perto do limite')).toHaveLength(1);
    expect(foot).not.toHaveTextContent('no limite');
  });

  it('a window used up says it is at the limit', () => {
    renderFoot([
      saved(MACHINE),
      read([
        { limitType: 'five_hour', utilization: 0.2 },
        { limitType: 'seven_day', utilization: 1 },
      ]),
      ...WORKING_ON_THE_MACHINE_ACCOUNT,
    ]);
    const foot = screen.getByRole('button', { name: /^Conta em uso:/ });
    expect(within(foot).getAllByText('no limite')).toHaveLength(1);
    expect(within(foot).getByRole('progressbar', { name: 'Semana' })).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
  });

  it('an account that spends usage credits says so', () => {
    renderFoot([
      saved(MACHINE),
      ...WORKING_ON_THE_MACHINE_ACCOUNT,
      {
        type: 'usage.rate_limited',
        payload: {
          sessionId: 's1',
          status: 'allowed',
          resetsAt: fromNow(70),
          limitType: 'five_hour',
          utilization: 0.5,
          usingOverage: true,
          accountId: 'default',
        },
      },
    ]);
    expect(screen.getByRole('button', { name: /^Conta em uso:/ })).toHaveTextContent(
      'gastando créditos de uso',
    );
  });

  it('an account near its limit gives the place to the next one with room', () => {
    renderFoot(TWO_ACCOUNTS);
    const foot = screen.getByRole('button', { name: 'Conta em uso: Pessoal · max' });
    expect(foot).toHaveTextContent('Pessoal · max');
  });

  it('a reading older than a quarter of an hour says how old it is', () => {
    renderFoot(WITH_ROOM, { minutesAgo: 20 });
    expect(screen.getByRole('button', { name: /^Conta em uso:/ })).toHaveTextContent(
      'lido há 20 min',
    );
  });

  it('a recent reading does not say its age', () => {
    renderFoot(WITH_ROOM, { minutesAgo: 5 });
    expect(screen.getByRole('button', { name: /^Conta em uso:/ })).not.toHaveTextContent('lido há');
  });

  it('an account without a reading shows no bar, says so and offers to read', () => {
    renderFoot([saved(MACHINE)]);
    const foot = screen.getByRole('button', { name: 'Conta em uso: Conta desta máquina · team' });
    expect(within(foot).queryByRole('progressbar')).toBeNull();
    expect(foot).toHaveTextContent('Consumo ainda não lido');
    expect(screen.getByRole('button', { name: 'Ler consumo' })).toBeEnabled();
  });

  it('an account with a reading does not offer to read', () => {
    renderFoot(WITH_ROOM);
    expect(screen.queryByRole('button', { name: 'Ler consumo' })).toBeNull();
  });

  it('two clicks on reading before the foot renders again ask the service once', async () => {
    const checkAccount = vi.fn<ApiClient['checkAccount']>(() => new Promise(() => undefined));
    renderFoot([saved(MACHINE)], { client: fakeClient({ checkAccount }) });
    const readUsage = screen.getByRole('button', { name: 'Ler consumo' });
    act(() => {
      readUsage.click();
      readUsage.click();
    });
    await waitFor(() => {
      expect(checkAccount).toHaveBeenCalledWith('default');
    });
    expect(checkAccount).toHaveBeenCalledTimes(1);
  });

  it('while the reading runs the button says so and cannot be clicked', async () => {
    const checkAccount = vi.fn<ApiClient['checkAccount']>(() => new Promise(() => undefined));
    const { user } = renderFoot([saved(MACHINE)], { client: fakeClient({ checkAccount }) });
    await user.click(screen.getByRole('button', { name: 'Ler consumo' }));
    expect(await screen.findByRole('button', { name: 'Lendo…' })).toBeDisabled();
  });

  it('a reading the service refused says so and can be asked again', async () => {
    const checkAccount = vi
      .fn<ApiClient['checkAccount']>()
      .mockRejectedValue(new ApiError(500, 'internal', 'No answer.'));
    const { user } = renderFoot([saved(MACHINE)], { client: fakeClient({ checkAccount }) });
    await user.click(screen.getByRole('button', { name: 'Ler consumo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para ler o consumo.');
    expect(screen.getByRole('button', { name: 'Ler consumo' })).toBeEnabled();
  });

  it('a reading that brings nothing says the account did not inform its use', async () => {
    const checkAccount = vi
      .fn<ApiClient['checkAccount']>()
      .mockResolvedValue({ account: MACHINE, loginCommand: null });
    const { user } = renderFoot([saved(MACHINE)], { client: fakeClient({ checkAccount }) });
    await user.click(screen.getByRole('button', { name: 'Ler consumo' }));
    expect(await screen.findByText('A conta não informou o consumo.')).toBeInTheDocument();
  });

  it('the reading that arrives takes the offer away', async () => {
    const { store } = renderFoot([saved(MACHINE)]);
    const [arrived] = envelopes([read([{ limitType: 'five_hour', utilization: 0.42 }])], 900);
    if (!arrived) throw new Error('fixture without the reading');
    act(() => {
      store.getState().applyEvent({ ...arrived, at: fromNow(0) });
    });
    expect(await screen.findByRole('progressbar', { name: 'Sessão de 5 h' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ler consumo' })).toBeNull();
  });

  it('follows the account of the session that is working', () => {
    renderFoot([
      ...TWO_ACCOUNTS,
      {
        type: 'session.account_changed',
        payload: {
          sessionId: 's1',
          accountId: 'acc-2',
          previousAccountId: null,
          reason: 'started',
          limitType: null,
          resetsAt: null,
        },
      },
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
    ]);
    expect(screen.getByRole('button', { name: 'Conta em uso: Pessoal · max' })).toBeVisible();
  });

  it('a click opens the accounts', async () => {
    const { onOpen, user } = renderFoot(TWO_ACCOUNTS);
    await user.click(screen.getByRole('button', { name: /^Conta em uso:/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
