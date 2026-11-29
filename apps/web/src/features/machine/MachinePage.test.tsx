import { type Account, DEFAULT_ACCOUNT_ID, type MachineCheck } from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { embedPage, PANEL_ORIGIN } from '../../testing/embedding.ts';
import { envelopes, FIXTURE_TIME, shopRegistered } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { MachinePage } from './MachinePage.tsx';

const SYSTEM_PYTHON = { path: '/usr/bin/python3', version: '3.9.6', supported: true };
const NEW_PYTHON = { path: '/opt/homebrew/bin/python3', version: '3.14.1', supported: true };

function machine(overrides: Partial<MachineCheck> = {}): MachineCheck {
  return {
    checkedAt: FIXTURE_TIME,
    claudeCode: { path: '/usr/local/bin/claude', version: '2.1.332' },
    python: {
      inUse: NEW_PYTHON.path,
      found: NEW_PYTHON,
      candidates: [NEW_PYTHON, SYSTEM_PYTHON],
    },
    projectsFolder: { path: '/repos', chosen: true },
    adaptedProjects: [
      { name: 'shop', path: '/repos/shop' },
      { name: 'stock', path: '/repos/stock' },
    ],
    ...overrides,
  };
}

const SIGNED_IN: Account['identity'] = {
  organization: 'Company',
  plan: 'team',
  email: 'p•••@company.test',
  authentication: null,
  checkedAt: FIXTURE_TIME,
};

interface MachineOptions {
  identity?: Account['identity'];
  withProject?: boolean;
}

function renderMachine(
  overrides: Partial<ApiClient> = {},
  { identity = SIGNED_IN, withProject = true }: MachineOptions = {},
) {
  const store = createPanelStore();
  const account: Account = {
    id: DEFAULT_ACCOUNT_ID,
    label: '',
    configDirectory: null,
    enabled: true,
    allowedProjectIds: null,
    identity,
  };
  const events = envelopes([
    ...(withProject ? shopRegistered : []),
    { type: 'account.saved', payload: { account } },
  ]);
  for (const event of events) store.getState().applyEvent(event);
  const checkMachine = vi.fn<ApiClient['checkMachine']>().mockResolvedValue(machine());
  renderWithPanel(<MachinePage />, {
    client: fakeClient({ checkMachine, ...overrides }),
    store,
    path: '/setup',
    routePattern: '/setup',
  });
  return { user: userEvent.setup(), checkMachine };
}

function headOf(name: string) {
  return screen.getByRole('button', { name: new RegExp(`^${name}`) });
}

async function openStep(user: ReturnType<typeof userEvent.setup>, name: string) {
  await waitFor(() => {
    expect(headOf(name)).not.toHaveTextContent('Não conferido');
  });
  if (headOf(name).getAttribute('aria-expanded') !== 'true') await user.click(headOf(name));
}

describe('the setup of the machine', () => {
  it('a machine with everything has every step ready', async () => {
    renderMachine();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Configuração desta máquina' }),
    ).toBeVisible();
    await waitFor(() => {
      expect(headOf('Claude Code')).toHaveTextContent('Pronto');
    });
    expect(screen.queryByRole('button', { name: /^Avisos/ })).toBeNull();
    for (const name of ['Projetos', 'Python das skills']) {
      expect(headOf(name)).toHaveTextContent('Pronto');
    }
  });

  it('a machine without Claude Code says so and leads to how to install it', async () => {
    const { user } = renderMachine({
      checkMachine: () => Promise.resolve(machine({ claudeCode: { path: null, version: null } })),
    });
    await openStep(user, 'Claude Code');
    expect(headOf('Claude Code')).toHaveTextContent('Falta fazer');
    expect(screen.getByText('O Claude Code não foi encontrado nesta máquina.')).toBeVisible();
    const link = screen.getByRole('link', { name: /Como instalar o Claude Code/ });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });

  it('an account nobody signed in to asks the service for a sign-in opening, on a click', async () => {
    const openTerminal = vi
      .fn<ApiClient['openTerminal']>()
      .mockReturnValue(new Promise(() => undefined));
    const { user } = renderMachine({ openTerminal }, { identity: null });
    await openStep(user, 'Claude Code');
    expect(headOf('Claude Code')).toHaveTextContent('Falta fazer');
    expect(openTerminal).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole('button', { name: 'Entrar na conta Conta desta máquina no terminal' }),
    );
    expect(openTerminal).toHaveBeenCalledWith({
      kind: 'account_login',
      accountId: DEFAULT_ACCOUNT_ID,
    });
    expect(screen.getByText('Abrindo o terminal…')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Entrar na conta Conta desta máquina no terminal' }),
    ).toBeDisabled();
  });

  it('an account already signed in offers no sign-in, only the check', async () => {
    const checkAccount = vi
      .fn<ApiClient['checkAccount']>()
      .mockRejectedValue(
        new ApiError({ status: 500, code: 'failed', message: 'The engine did not answer.' }),
      );
    const { user } = renderMachine({ checkAccount });
    await openStep(user, 'Claude Code');
    expect(screen.queryByRole('button', { name: /^Entrar na conta/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Conferir a conta Conta desta máquina' }));
    expect(checkAccount).toHaveBeenCalledWith(DEFAULT_ACCOUNT_ID);
    expect(await screen.findByText('Não deu para conferir a conta.')).toBeVisible();
  });

  it('a project with the team skills is added with one click, and the known one leads to its setup', async () => {
    const registerProject = vi.fn<ApiClient['registerProject']>().mockResolvedValue({
      id: 'p2',
      name: 'stock',
      path: '/repos/stock',
      createdAt: FIXTURE_TIME,
    });
    const { user } = renderMachine({ registerProject });
    await openStep(user, 'Projetos');
    const list = screen.getByRole('list', { name: /Projetos com as skills do time/ });
    const [shop, stock] = within(list).getAllByRole('listitem');
    expect(within(shop!).getByRole('link', { name: 'Configurar Shop' })).toHaveAttribute(
      'href',
      '/projects/p1/setup',
    );
    await user.click(within(stock!).getByRole('button', { name: 'Adicionar stock' }));
    expect(registerProject).toHaveBeenCalledWith({ path: '/repos/stock' });
  });

  it('without a project the step is what to do', async () => {
    renderMachine({}, { withProject: false });
    await waitFor(() => {
      expect(headOf('Projetos')).toHaveAttribute('aria-expanded', 'true');
    });
    expect(headOf('Projetos')).toHaveTextContent('Falta fazer');
  });

  it('the projects folder is chosen by walking to it', async () => {
    const chooseProjectsFolder = vi
      .fn<ApiClient['chooseProjectsFolder']>()
      .mockRejectedValue(
        new ApiError({ status: 400, code: 'refused', message: 'This folder does not exist.' }),
      );
    const { user } = renderMachine({
      chooseProjectsFolder,
      directories: (path) => Promise.resolve({ path: path ?? '/repos', parent: '/', entries: [] }),
    });
    await openStep(user, 'Projetos');
    await user.click(screen.getByRole('button', { name: 'Trocar a pasta' }));
    const dialog = await screen.findByRole('dialog', { name: 'Escolher a pasta dos projetos' });
    const use = within(dialog).getByRole('button', { name: 'Usar esta pasta' });
    await waitFor(() => {
      expect(use).toBeEnabled();
    });
    await user.click(use);
    expect(chooseProjectsFolder).toHaveBeenCalledWith('/repos');
    expect(await within(dialog).findByText('A pasta não foi gravada.')).toBeVisible();
  });

  it('another python is chosen among the ones found', async () => {
    const choosePython = vi
      .fn<ApiClient['choosePython']>()
      .mockRejectedValue(new ApiError({ status: 400, code: 'refused', message: 'no' }));
    const { user } = renderMachine({ choosePython });
    await openStep(user, 'Python das skills');
    await user.click(screen.getByRole('radio', { name: /Python 3\.9\.6/ }));
    expect(choosePython).toHaveBeenCalledWith(SYSTEM_PYTHON.path);
    expect(await screen.findByText('O Python não foi trocado.')).toBeVisible();
  });

  it('a python too old is shown, and cannot be chosen', async () => {
    const old = { path: '/old/python3', version: '3.8.1', supported: false };
    const { user } = renderMachine({
      checkMachine: () =>
        Promise.resolve(
          machine({ python: { inUse: old.path, found: old, candidates: [old, NEW_PYTHON] } }),
        ),
    });
    await openStep(user, 'Python das skills');
    expect(headOf('Python das skills')).toHaveTextContent('Falta fazer');
    expect(screen.getByText(/Python 3\.8\.1, antigo demais/)).toBeVisible();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
  });

  it('a check that fails says so and tries again on request', async () => {
    const checkMachine = vi
      .fn<ApiClient['checkMachine']>()
      .mockRejectedValueOnce(new ApiError({ status: 500, code: 'failed', message: 'boom' }))
      .mockResolvedValue(machine());
    const { user } = renderMachine({ checkMachine });
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(headOf('Claude Code')).toHaveTextContent('Pronto');
    });
  });
});

describe('signing in to an account in a terminal', () => {
  const opened = {
    terminalId: 't-3',
    command: 'CLAUDE_CONFIG_DIR=/home/dev/.crowd-control/accounts/default claude',
    directory: '/home/dev',
  };
  const signIn = { name: 'Entrar na conta Conta desta máquina no terminal' };

  function signingIn() {
    const openTerminal = vi.fn<ApiClient['openTerminal']>().mockResolvedValue(opened);
    const checkAccount = vi.fn<ApiClient['checkAccount']>().mockImplementation((accountId) =>
      Promise.resolve({
        account: {
          id: accountId,
          label: '',
          configDirectory: null,
          enabled: true,
          allowedProjectIds: null,
          identity: SIGNED_IN,
        },
        loginCommand: null,
      }),
    );
    const rendered = renderMachine({ openTerminal, checkAccount }, { identity: null });
    return { ...rendered, openTerminal, checkAccount };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('inside the editor the id goes to the window around the page, and the command stays out', async () => {
    const { postMessage } = embedPage();
    const { user } = signingIn();
    await openStep(user, 'Claude Code');
    await user.click(screen.getByRole('button', signIn));
    const sent = await screen.findByRole('region', { name: 'Terminal aberto no VS Code' });
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: 'crowd-control:open-terminal', terminalId: 't-3' },
      PANEL_ORIGIN,
    );
    expect(sent).not.toHaveTextContent('claude');
    expect(sent).toHaveFocus();
  });

  it('in a browser of its own it shows where and what to run, with a copy button', async () => {
    const { user } = signingIn();
    await openStep(user, 'Claude Code');
    await user.click(screen.getByRole('button', signIn));
    const yours = await screen.findByRole('region', { name: 'Rode o comando num terminal' });
    expect(
      within(yours)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Abra um terminal nesta pasta:/home/dev',
      expect.stringContaining(`Rode este comando:${opened.command}`),
    ]);
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await user.click(within(yours).getByRole('button', { name: 'Copiar comando' }));
    expect(writeText).toHaveBeenCalledWith(opened.command);
    expect(await within(yours).findByText('Comando copiado.')).toBeVisible();
    vi.unstubAllGlobals();
  });

  it('"Conferir" reads who is in the account and checks the machine again', async () => {
    const { user, checkAccount, checkMachine } = signingIn();
    await openStep(user, 'Claude Code');
    await user.click(screen.getByRole('button', signIn));
    const yours = await screen.findByRole('region', { name: 'Rode o comando num terminal' });
    const checksBefore = checkMachine.mock.calls.length;
    await user.click(within(yours).getByRole('button', { name: 'Conferir' }));
    expect(checkAccount).toHaveBeenCalledWith(DEFAULT_ACCOUNT_ID);
    await waitFor(() => {
      expect(checkMachine.mock.calls).toHaveLength(checksBefore + 1);
    });
  });

  it('a check after the terminal that fails says so', async () => {
    const { user, checkAccount } = signingIn();
    checkAccount.mockRejectedValue(
      new ApiError({ status: 500, code: 'failed', message: 'The account did not answer.' }),
    );
    await openStep(user, 'Claude Code');
    await user.click(screen.getByRole('button', signIn));
    const yours = await screen.findByRole('region', { name: 'Rode o comando num terminal' });
    await user.click(within(yours).getByRole('button', { name: 'Conferir' }));
    expect(await screen.findByText('The account did not answer.')).toBeVisible();
  });

  it('the other accounts are one link away', async () => {
    const { user } = renderMachine();
    await openStep(user, 'Claude Code');
    expect(screen.getByRole('link', { name: 'Contas do Claude' })).toHaveAttribute(
      'href',
      '/accounts',
    );
  });
});
