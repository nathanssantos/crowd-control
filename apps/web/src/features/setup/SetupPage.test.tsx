import {
  type Connection,
  type ConnectionsResponse,
  NO_PERMISSION_POLICY,
  type SetupResponse,
} from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { readyDetails, SETUP_READY, setupDetails, setupReport } from '../../testing/setup.ts';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { SetupPage } from './SetupPage.tsx';

const NEVER_CHECKED: ConnectionsResponse = { available: true, checkedAt: null, connections: [] };

function connection(overrides: Partial<Connection>): Connection {
  return {
    source: 'tasks',
    provider: 'board',
    state: 'ok',
    message: null,
    fix: null,
    ...overrides,
  };
}

function checkedWith(connections: Connection[]): ConnectionsResponse {
  return { available: true, checkedAt: FIXTURE_TIME, connections };
}

function answering(report = setupReport()): SetupResponse {
  return { available: true, report };
}

function renderSetup(overrides: Partial<ApiClient> = {}, path = '/projects/p1/setup') {
  const store = createPanelStore();
  for (const event of envelopes(shopStarted)) store.getState().applyEvent(event);
  const actions = shellActionsOfTheTest();
  renderWithPanel(
    <ShellActionsContext value={actions}>
      <SetupPage />
    </ShellActionsContext>,
    {
      client: fakeClient({
        checkSetup: () => Promise.resolve(answering()),
        setupDetails: () => Promise.resolve({ available: true, details: setupDetails() }),
        connections: () => Promise.resolve(NEVER_CHECKED),
        terminalOpenings: () => Promise.resolve([]),
        permissionPolicy: () => Promise.resolve(NO_PERMISSION_POLICY),
        adapter: () =>
          Promise.resolve({
            file: '.claude/projeto.json',
            schema: null,
            schemaPath: null,
            current: null,
            version: null,
            problems: [],
          }),
        ...overrides,
      }),
      store,
      path,
      routePattern: '/projects/:projectId/setup',
    },
  );
  return { user: userEvent.setup(), actions };
}

function stepNamed(name: string) {
  return screen.getByRole('region', { name });
}

function headOf(name: string) {
  return within(stepNamed(name)).getByRole('button', { name: new RegExp(`^${name}`) });
}

const READY_CLIENT: Partial<ApiClient> = {
  checkSetup: () => Promise.resolve(answering(SETUP_READY)),
  setupDetails: () => Promise.resolve({ available: true, details: readyDetails() }),
};

describe('the steps of a project setup', () => {
  it('the policy and the adapter of the project come after the steps, even without the setup skill', async () => {
    renderSetup({ checkSetup: () => Promise.resolve({ available: false, report: null }) });
    expect(await screen.findByText('Este projeto não tem a skill de configuração.')).toBeVisible();
    expect(await screen.findByRole('region', { name: 'Política de permissão' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Adaptador do time' })).toBeVisible();
  });

  it('checks the machine on opening and names the page by the project', async () => {
    const checkSetup = vi.fn<ApiClient['checkSetup']>().mockResolvedValue(answering());
    renderSetup({ checkSetup });
    expect(screen.getByRole('heading', { level: 1, name: 'Configuração de Shop' })).toBeVisible();
    expect(await screen.findByText('Faltam 2 passos para trabalhar.')).toBeVisible();
    expect(checkSetup).toHaveBeenCalledTimes(1);
    expect(checkSetup).toHaveBeenCalledWith('p1');
  });

  it('every step says its state, and the first thing to do is open', async () => {
    renderSetup();
    await screen.findByText('Faltam 2 passos para trabalhar.');
    expect(
      screen
        .getAllByRole('listitem')
        .filter((item) => item.dataset.step !== undefined)
        .map((item) => item.dataset.step),
    ).toEqual(['tools', 'keys', 'identity', 'notes', 'proof']);
    expect(headOf('Ferramentas')).toHaveTextContent('Falta fazer');
    expect(headOf('Ferramentas')).toHaveAttribute('aria-expanded', 'true');
    expect(headOf('Chaves')).toHaveTextContent('Falta fazer');
    expect(headOf('Chaves')).toHaveAttribute('aria-expanded', 'false');
    expect(headOf('Quem é você')).toHaveTextContent('Pronto');
    expect(headOf('Notas pessoais')).toHaveTextContent('Pronto');
    expect(headOf('Prova')).toHaveTextContent('Não conferido');
  });

  it('one missing step is said in the singular', async () => {
    renderSetup({
      setupDetails: () => Promise.resolve({ available: true, details: readyDetails() }),
    });
    expect(await screen.findByText('Falta 1 passo para trabalhar.')).toBeVisible();
  });

  it('a machine with everything says it is ready', async () => {
    renderSetup(READY_CLIENT);
    expect(await screen.findByText('Tudo pronto para trabalhar.')).toBeVisible();
  });

  it('while the doctor runs, the keys can already be filled in', async () => {
    renderSetup({ checkSetup: () => new Promise<SetupResponse>(() => undefined) });
    expect(await screen.findByLabelText('Valor de BOARD_API_TOKEN')).toBeEnabled();
    expect(screen.queryByText('Tudo pronto para trabalhar.')).toBeNull();
  });

  it('a project without the setup skill says so and offers no step', async () => {
    renderSetup({
      checkSetup: () => Promise.resolve({ available: false, report: null }),
      setupDetails: () => Promise.resolve({ available: false, details: null }),
    });
    expect(await screen.findByText('Este projeto não tem a skill de configuração.')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Passos da configuração' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolver com o agente' })).toBeNull();
  });

  it('a project without the adapter says which file is missing, instead of loading forever', async () => {
    const { user } = renderSetup({
      checkSetup: () => Promise.reject(new ApiError(502, 'failed', 'The doctor crashed.')),
      setupDetails: () => Promise.resolve({ available: false, details: null }),
    });
    await user.click(await screen.findByRole('button', { name: /^Chaves/ }));
    expect(
      await screen.findByText('Este projeto não tem o adaptador do time (.claude/projeto.json).'),
    ).toBeVisible();
  });

  it('"Conferir de novo" checks again and shows the new verdict', async () => {
    const checkSetup = vi
      .fn<ApiClient['checkSetup']>()
      .mockResolvedValueOnce(answering())
      .mockResolvedValue(answering(SETUP_READY));
    const { user } = renderSetup({
      checkSetup,
      setupDetails: () => Promise.resolve({ available: true, details: readyDetails() }),
    });
    await screen.findByText('Falta 1 passo para trabalhar.');
    await user.click(screen.getByRole('button', { name: 'Conferir de novo' }));
    expect(await screen.findByText('Tudo pronto para trabalhar.')).toBeVisible();
    expect(checkSetup).toHaveBeenCalledTimes(2);
  });

  it('while it checks, the button cannot start a second check', async () => {
    renderSetup({ checkSetup: () => new Promise<SetupResponse>(() => undefined) });
    expect(
      await screen.findByText('Conferindo a máquina…', { selector: '[role=status]' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conferir de novo' })).toBeDisabled();
  });

  it('a skill that fails shows what the service said and tries again on request', async () => {
    const checkSetup = vi
      .fn<ApiClient['checkSetup']>()
      .mockRejectedValueOnce(new ApiError(502, 'skill_failed', 'The doctor script crashed.'))
      .mockResolvedValue(answering(SETUP_READY));
    const { user } = renderSetup({
      checkSetup,
      setupDetails: () => Promise.resolve({ available: true, details: readyDetails() }),
    });
    expect(await screen.findByText('The doctor script crashed.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Tudo pronto para trabalhar.')).toBeVisible();
  });

  it('details that fail are told in their steps, and the tools still show', async () => {
    const { user } = renderSetup({
      setupDetails: () =>
        Promise.reject(new ApiError(502, 'failed', 'The setup skill did not answer.')),
    });
    expect(await screen.findByText('install JDK 21 and point JAVA_HOME at it')).toBeVisible();
    await user.click(headOf('Chaves'));
    expect(
      await screen.findByText('Não deu para ler as chaves, a identidade e as notas.'),
    ).toBeVisible();
  });

  it('a project the panel does not know explains itself and checks nothing', () => {
    const checkSetup = vi.fn<ApiClient['checkSetup']>();
    renderSetup({ checkSetup }, '/projects/unknown/setup');
    expect(screen.getByText('Projeto não encontrado')).toBeVisible();
    expect(checkSetup).not.toHaveBeenCalled();
  });
});

describe('the tools step', () => {
  it('what is missing to work comes with how to fix it, and the optional apart', async () => {
    renderSetup();
    const required = await screen.findByRole('region', { name: 'Falta para trabalhar' });
    const [gh, java] = within(required).getAllByRole('listitem');
    expect(gh).toHaveTextContent('gh auth login');
    expect(java).toHaveTextContent('install JDK 21 and point JAVA_HOME at it');
    const optional = screen.getByRole('region', { name: 'Opcional' });
    expect(within(optional).getByRole('listitem')).toHaveTextContent('open Docker Desktop');
  });

  it('only a fix that is a command is offered in the terminal', async () => {
    renderSetup();
    expect(await screen.findByRole('button', { name: 'Abrir no terminal: gh' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Abrir no terminal: java 21' })).toBeNull();
  });

  it('a fix the skill did not give is said as such', async () => {
    renderSetup({ checkSetup: () => Promise.resolve(answering(setupReport({ fixes: {} }))) });
    const required = await screen.findByRole('region', { name: 'Falta para trabalhar' });
    expect(within(required).getAllByText('A skill não disse como consertar.')).toHaveLength(2);
  });
});

describe('the identity step', () => {
  it('comes filled in with what was found, to be confirmed before saving', async () => {
    const saveSetupIdentity = vi.fn<ApiClient['saveSetupIdentity']>().mockResolvedValue(undefined);
    const details = setupDetails();
    const { user } = renderSetup({
      saveSetupIdentity,
      setupDetails: () =>
        Promise.resolve({
          available: true,
          details: {
            ...details,
            identity: {
              ...details.identity,
              login: null,
              emails: [],
              suggestedEmails: ['found@company.test'],
            },
          },
        }),
    });
    await screen.findByText(/passos para trabalhar/);
    await user.click(headOf('Quem é você'));
    expect(screen.getByLabelText('Usuário no github')).toHaveValue('person');
    expect(screen.getByLabelText('E-mails dos seus commits')).toHaveValue('found@company.test');
    expect(screen.getByText(/Confira antes de gravar/)).toBeVisible();
    await user.type(
      screen.getByLabelText('E-mails dos seus commits'),
      '{Enter}second@company.test',
    );
    await user.click(screen.getByRole('button', { name: 'Gravar identidade' }));
    expect(saveSetupIdentity).toHaveBeenCalledWith('p1', {
      login: 'person',
      emails: ['found@company.test', 'second@company.test'],
    });
    expect(await screen.findByText('Identidade gravada.')).toBeVisible();
  });

  it('cannot be saved without an e-mail', async () => {
    const { user } = renderSetup();
    await screen.findByText(/passos para trabalhar/);
    await user.click(headOf('Quem é você'));
    await user.clear(screen.getByLabelText('E-mails dos seus commits'));
    expect(screen.getByRole('button', { name: 'Gravar identidade' })).toBeDisabled();
  });
});

describe('the notes step', () => {
  const NOTE = {
    file: '/repos/shop/CLAUDE.local.md',
    line: 12,
    kind: 'squash',
    text: 'always squash',
    teamRule: 'merge commit',
    editable: true,
  };

  it('each conflicting line shows the rule of the team and changes only on a choice', async () => {
    const decideSetupNote = vi.fn<ApiClient['decideSetupNote']>().mockResolvedValue(undefined);
    const details = setupDetails({ notes: [NOTE] });
    const { user } = renderSetup({
      decideSetupNote,
      setupDetails: () => Promise.resolve({ available: true, details }),
    });
    await screen.findByText(/passos para trabalhar/);
    await user.click(headOf('Notas pessoais'));
    expect(screen.getByText('always squash')).toBeVisible();
    expect(stepNamed('Notas pessoais')).toHaveTextContent('Regra do time: merge commit');
    expect(decideSetupNote).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remover a linha 12' }));
    expect(decideSetupNote).toHaveBeenCalledWith('p1', {
      line: 12,
      text: 'always squash',
      decision: 'remove',
    });
  });

  it('a line of the global file has no button, only what it is', async () => {
    const details = setupDetails({ notes: [{ ...NOTE, editable: false }] });
    const { user } = renderSetup({
      setupDetails: () => Promise.resolve({ available: true, details }),
    });
    await screen.findByText(/passos para trabalhar/);
    await user.click(headOf('Notas pessoais'));
    expect(screen.getByText(/arquivo global/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Remover a linha/ })).toBeNull();
  });
});

describe('the proof and the connections', () => {
  const FAILED = [
    connection({ source: 'code', provider: 'github' }),
    connection({
      state: 'error',
      message: 'URLError: certificate verify failed',
      fix: { kind: 'certificate' },
    }),
    connection({ source: 'time_tracking', provider: null, state: 'not_configured' }),
    connection({
      source: 'design',
      provider: 'canvas',
      state: 'error',
      message: 'sem credencial',
      fix: { kind: 'missing_key', key: 'BOARD_API_TOKEN' },
    }),
  ];

  it('runs only when asked, and says the state of each source', async () => {
    const checkConnections = vi
      .fn<ApiClient['checkConnections']>()
      .mockResolvedValue(checkedWith(FAILED));
    const { user } = renderSetup({ checkConnections });
    await screen.findByText(/passos para trabalhar/);
    await user.click(headOf('Prova'));
    expect(checkConnections).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Conferir as conexões' }));
    const list = await screen.findByRole('list', { name: 'Conexões do projeto' });
    const [code, tasks, hours, design] = within(list).getAllByRole('listitem');
    expect(code).toHaveTextContent('Respondeu');
    expect(tasks).toHaveTextContent('Falhou');
    expect(tasks).toHaveTextContent('certificate verify failed');
    expect(hours).toHaveTextContent('Não configurada');
    expect(design).toHaveTextContent('Falta a chave BOARD_API_TOKEN.');
    expect(headOf('Prova')).toHaveTextContent('Falta fazer');
  });

  it('a certificate the python refused leads to the machine setup', async () => {
    const { user } = renderSetup({ connections: () => Promise.resolve(checkedWith(FAILED)) });
    await user.click(await screen.findByRole('tab', { name: 'Conexões' }));
    expect(await screen.findByRole('link', { name: 'Escolher o Python' })).toHaveAttribute(
      'href',
      '/setup',
    );
  });

  it('a missing key leads to its field, ready to type', async () => {
    const { user } = renderSetup({ connections: () => Promise.resolve(checkedWith(FAILED)) });
    await user.click(await screen.findByRole('tab', { name: 'Conexões' }));
    await user.click(await screen.findByRole('button', { name: 'Gravar BOARD_API_TOKEN' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Valor de BOARD_API_TOKEN')).toHaveFocus();
    });
  });

  it('a key the source refused leads to its field even though it is already written', async () => {
    const refused = connection({
      state: 'error',
      message: 'HTTP 401',
      fix: { kind: 'refused_key', key: 'GITHUB_TOKEN' },
    });
    const { user } = renderSetup({ connections: () => Promise.resolve(checkedWith([refused])) });
    await user.click(await screen.findByRole('tab', { name: 'Conexões' }));
    expect(
      await screen.findByText('A fonte recusou a chave GITHUB_TOKEN. Grave outra.'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Gravar GITHUB_TOKEN' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Valor de GITHUB_TOKEN')).toHaveFocus();
    });
  });

  it('a check that fails says so and leaves the last result', async () => {
    const { user } = renderSetup({
      connections: () => Promise.resolve(checkedWith([connection({})])),
      checkConnections: () =>
        Promise.reject(new ApiError(502, 'failed', 'The queue skill did not answer.')),
    });
    await user.click(await screen.findByRole('tab', { name: 'Conexões' }));
    await user.click(await screen.findByRole('button', { name: 'Conferir agora' }));
    expect(await screen.findByText('Não deu para conferir as conexões.')).toBeVisible();
    expect(screen.getByText('Respondeu')).toBeVisible();
  });

  it('nobody checked yet is not shown as everything fine', async () => {
    const { user } = renderSetup();
    await user.click(await screen.findByRole('tab', { name: 'Conexões' }));
    expect(await screen.findByText('Ninguém conferiu as conexões ainda.')).toBeVisible();
  });
});

describe('what comes after the setup', () => {
  it('"Resolver com o agente" asks the setup skill in a new session and goes there', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's7' });
    const { user } = renderSetup({ createRequest });
    await user.click(await screen.findByRole('button', { name: 'Resolver com o agente' }));
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        text: '/setup-project',
        target: { kind: 'new' },
      }),
    );
    expect(await screen.findByText('session page of the test router')).toBeVisible();
  });

  it('two clicks before the screen redraws ask once', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockReturnValue(new Promise(() => undefined));
    renderSetup({ createRequest });
    const solve = await screen.findByRole('button', { name: 'Resolver com o agente' });
    solve.click();
    solve.click();
    await waitFor(() => {
      expect(createRequest).toHaveBeenCalledTimes(1);
    });
    await screen.findByRole('button', { name: 'Abrindo a sessão…' });
    expect(createRequest).toHaveBeenCalledTimes(1);
  });

  it('a request that does not reach the service says so and can be tried again', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockRejectedValue(new ApiError(500, 'internal', 'The engine is not installed.'));
    const { user } = renderSetup({ createRequest });
    await user.click(await screen.findByRole('button', { name: 'Resolver com o agente' }));
    expect(await screen.findByText('The engine is not installed.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Resolver com o agente' })).toBeEnabled();
  });

  it('a new request starts in this project', async () => {
    const { user, actions } = renderSetup();
    await user.click(await screen.findByRole('button', { name: 'Fazer um pedido' }));
    expect(actions.openRequestDialog).toHaveBeenCalledWith({ projectId: 'p1', text: '' });
  });
});
