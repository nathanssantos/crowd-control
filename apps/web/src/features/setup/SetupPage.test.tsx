import {
  NO_PERMISSION_POLICY,
  type SetupReport,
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
import { SetupPage } from './SetupPage.tsx';

function report(overrides: Partial<SetupReport> = {}): SetupResponse {
  return {
    available: true,
    report: {
      checkedAt: FIXTURE_TIME,
      missingRequired: ['java 21', 'node 22'],
      missingOptional: ['docker'],
      missingKeys: ['BOARD_API_TOKEN'],
      presentKeys: ['GITHUB_TOKEN'],
      fixes: {
        'java 21': 'install JDK 21 and point JAVA_HOME at it',
        docker: 'open Docker Desktop',
      },
      keysFile: '/repos/shop/.env.local',
      ...overrides,
    },
  };
}

const READY = {
  missingRequired: [],
  missingOptional: [],
  missingKeys: [],
  presentKeys: [],
  fixes: {},
  keysFile: null,
};

function renderSetup(overrides: Partial<ApiClient>, path = '/projects/p1/setup') {
  const store = createPanelStore();
  for (const event of envelopes(shopStarted)) store.getState().applyEvent(event);
  renderWithPanel(<SetupPage />, {
    client: fakeClient({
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
  });
  return userEvent.setup();
}

describe('setup of a project', () => {
  it('checks the machine on opening and names the page by the project', async () => {
    const checkSetup = vi.fn<ApiClient['checkSetup']>().mockResolvedValue(report());
    renderSetup({ checkSetup });
    expect(screen.getByRole('heading', { level: 1, name: 'Configuração de Shop' })).toBeVisible();
    expect(await screen.findByText('Faltam 2 itens obrigatórios.')).toBeVisible();
    expect(checkSetup).toHaveBeenCalledTimes(1);
    expect(checkSetup).toHaveBeenCalledWith('p1');
  });

  it('one missing item is said in the singular', async () => {
    renderSetup({
      checkSetup: () => Promise.resolve(report({ missingRequired: ['java 21'] })),
    });
    expect(await screen.findByText('Falta 1 item obrigatório.')).toBeVisible();
  });

  it('what is missing to work comes with how to fix it', async () => {
    renderSetup({ checkSetup: () => Promise.resolve(report()) });
    const required = await screen.findByRole('region', { name: 'Falta para trabalhar' });
    const [java, node] = within(required).getAllByRole('listitem');
    expect(java).toHaveTextContent('java 21');
    expect(java).toHaveTextContent('install JDK 21 and point JAVA_HOME at it');
    expect(node).toHaveTextContent('node 22');
    expect(node).toHaveTextContent('A skill não disse como consertar.');
  });

  it('what is optional has its own region, with its fix', async () => {
    renderSetup({ checkSetup: () => Promise.resolve(report()) });
    const optional = await screen.findByRole('region', { name: 'Opcional' });
    expect(within(optional).getByRole('listitem')).toHaveTextContent('open Docker Desktop');
  });

  it('keys show by name only, with the file they live in', async () => {
    renderSetup({ checkSetup: () => Promise.resolve(report()) });
    expect(await screen.findByRole('region', { name: 'Chaves que faltam' })).toHaveTextContent(
      'BOARD_API_TOKEN',
    );
    const present = screen.getByRole('region', { name: 'Chaves gravadas' });
    expect(present).toHaveTextContent('GITHUB_TOKEN');
    expect(present).toHaveTextContent('O painel mostra só o nome de cada chave.');
    expect(present).toHaveTextContent('/repos/shop/.env.local');
  });

  it('a machine with everything says it is ready and shows no empty region', async () => {
    renderSetup({ checkSetup: () => Promise.resolve(report(READY)) });
    expect(await screen.findByText('Tudo pronto para trabalhar.')).toBeVisible();
    expect(
      screen.getAllByRole('region').map((region) => region.querySelector('h2')?.textContent),
    ).toEqual(['Política de permissão', 'Adaptador do time']);
  });

  it('a project without the setup skill says so and offers nothing to solve', async () => {
    renderSetup({ checkSetup: () => Promise.resolve({ available: false, report: null }) });
    expect(await screen.findByText('Este projeto não tem a skill de configuração.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Resolver com o agente' })).toBeNull();
  });

  it('"Conferir de novo" checks again and shows the new verdict', async () => {
    const checkSetup = vi
      .fn<ApiClient['checkSetup']>()
      .mockResolvedValueOnce(report())
      .mockResolvedValue(report(READY));
    const user = renderSetup({ checkSetup });
    await screen.findByText('Faltam 2 itens obrigatórios.');
    await user.click(screen.getByRole('button', { name: 'Conferir de novo' }));
    expect(await screen.findByText('Tudo pronto para trabalhar.')).toBeVisible();
    expect(checkSetup).toHaveBeenCalledTimes(2);
  });

  it('while it checks, the button cannot start a second check', async () => {
    const checkSetup = vi
      .fn<ApiClient['checkSetup']>()
      .mockReturnValue(new Promise<SetupResponse>(() => undefined));
    renderSetup({ checkSetup });
    expect(await screen.findByText('Conferindo a máquina…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conferir de novo' })).toBeDisabled();
  });

  it('a skill that fails shows what the service said and tries again on request', async () => {
    const checkSetup = vi
      .fn<ApiClient['checkSetup']>()
      .mockRejectedValueOnce(new ApiError(502, 'skill_failed', 'The doctor script crashed.'))
      .mockResolvedValue(report(READY));
    const user = renderSetup({ checkSetup });
    expect(await screen.findByText('The doctor script crashed.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Tudo pronto para trabalhar.')).toBeVisible();
  });

  it('"Resolver com o agente" asks the setup skill in a new session and goes there', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's7' });
    const user = renderSetup({ checkSetup: () => Promise.resolve(report()), createRequest });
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
    renderSetup({ checkSetup: () => Promise.resolve(report()), createRequest });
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
    const user = renderSetup({ checkSetup: () => Promise.resolve(report()), createRequest });
    await user.click(await screen.findByRole('button', { name: 'Resolver com o agente' }));
    expect(await screen.findByText('The engine is not installed.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Resolver com o agente' })).toBeEnabled();
  });

  it('a project the panel does not know explains itself and checks nothing', () => {
    const checkSetup = vi.fn<ApiClient['checkSetup']>();
    renderSetup({ checkSetup }, '/projects/unknown/setup');
    expect(screen.getByText('Projeto não encontrado')).toBeVisible();
    expect(checkSetup).not.toHaveBeenCalled();
  });
});
