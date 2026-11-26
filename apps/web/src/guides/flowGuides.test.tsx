import { emptyWorkspace } from '@crowd-control/core';
import {
  type DomainEvent,
  type LoopLedger,
  type LoopsResponse,
  NO_PERMISSION_POLICY,
} from '@crowd-control/protocol';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { ApiClient } from '../api/client.ts';
import { SessionPageHost } from '../features/session/SessionPageHost.tsx';
import { AppShell } from '../features/shell/AppShell.tsx';
import { loopPage, loopsPage, setupPage, workPage } from '../pages.ts';
import { PanelContext } from '../panelContext.ts';
import { createPanelStore } from '../store/panelStore.ts';
import { fakeClient } from '../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../testing/fixtures.ts';
import { readCompletedGuides } from './progress.ts';

const LEDGER: LoopLedger = {
  schemaVersion: 1,
  scope: 'epic-9',
  title: 'epic-9 — Supplier form',
  status: 'RUNNING',
  mode: 'performance',
  lastTick: FIXTURE_TIME,
  reportUrl: null,
  limits: { devTotal: null, devPerLane: null, reviewers: null },
  startedAt: FIXTURE_TIME,
  endedAt: null,
  items: [{ number: '1', title: 'Survey', state: 'open', lane: 'docs', deps: [], badDeps: [] }],
  ready: ['1'],
  stuck: {},
  unreadableLines: 0,
  questions: [],
};

const LISTING: LoopsResponse = {
  available: true,
  unreadable: [],
  loops: [
    {
      scope: LEDGER.scope,
      title: LEDGER.title,
      status: LEDGER.status,
      mode: LEDGER.mode,
      lastTick: LEDGER.lastTick,
      reportUrl: null,
      updatedAt: FIXTURE_TIME,
      counts: { done: 0, open: 1, inProgress: 0, blocked: 0, dropped: 0 },
    },
  ],
};

function renderPanel(events: DomainEvent[], overrides: Partial<ApiClient> = {}) {
  const history = envelopes(events);
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of history) store.getState().applyEvent(event);
  const refreshWork = vi.fn<ApiClient['refreshWork']>();
  const client = fakeClient({
    sessionEvents: () => Promise.resolve(history),
    loops: () => Promise.resolve(LISTING),
    loop: () => Promise.resolve(LEDGER),
    work: () => Promise.resolve({ available: true, snapshot: null }),
    checkSetup: () => Promise.resolve({ available: false, report: null }),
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
    refreshWork,
    ...overrides,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PanelContext value={{ client, store }}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<p>home of the test</p>} />
              <Route path="sessions/:sessionId" element={<SessionPageHost />} />
              <Route path="projects/:projectId/loops" element={<loopsPage.Host />} />
              <Route path="projects/:projectId/loops/:scope" element={<loopPage.Host />} />
              <Route path="work" element={<workPage.Host />} />
              <Route path="projects/:projectId/setup" element={<setupPage.Host />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </PanelContext>
    </QueryClientProvider>,
  );
  return { refreshWork, user: userEvent.setup({ pointerEventsCheck: 0 }) };
}

async function startGuide(user: ReturnType<typeof userEvent.setup>, title: RegExp) {
  await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
  await user.click(screen.getByRole('menuitem', { name: title }));
}

function coachmark(title: string): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name: title });
}

afterEach(() => {
  window.localStorage.clear();
});

describe('guide of the flow of a session, walked by a person', () => {
  it('takes the person to a session and waits for them to open the flow', async () => {
    const { user } = renderPanel(shopStarted);
    await startGuide(user, /Ver o fluxo de uma sessão/);
    const first = await coachmark('Abra o fluxo');
    expect(first).toHaveTextContent('Passo 1 de 3');
    expect(screen.getByRole('tab', { name: 'Fluxo' })).toHaveAttribute('aria-selected', 'false');

    await user.click(screen.getByRole('tab', { name: 'Fluxo' }));
    const second = await coachmark('Cada caixa é um passo');
    await user.click(within(second).getByRole('button', { name: 'Próximo' }));
    const last = await coachmark('Clique numa caixa');
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));
    await waitFor(() => {
      expect(readCompletedGuides()).toEqual(['session-flow']);
    });
  });

  it('without a session it explains and offers the guide of asking', async () => {
    const { user } = renderPanel(shopStarted.slice(0, 1));
    await startGuide(user, /Ver o fluxo de uma sessão/);
    const only = await coachmark('Ainda não há sessão');
    expect(only).toHaveTextContent('Passo 1 de 1');
  });
});

describe('guide of following a loop, walked by a person', () => {
  it('waits for the person to open the loops and then one loop, and reads nothing by itself', async () => {
    const loop = vi.fn<ApiClient['loop']>().mockResolvedValue(LEDGER);
    const { user } = renderPanel(shopStarted, { loop });
    await startGuide(user, /Acompanhar um loop/);
    const first = await coachmark('Abra as opções do projeto');
    expect(first).toHaveTextContent('Passo 1 de 3');
    expect(within(first).queryByRole('button', { name: 'Próximo' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /Loops/ }));
    expect(await coachmark('Escolha o loop')).toHaveTextContent('Passo 2 de 3');
    expect(loop).not.toHaveBeenCalled();

    await user.click(await screen.findByRole('link', { name: /epic-9.*Supplier form/ }));
    const last = await coachmark('Leia o grafo');
    expect(last).toHaveTextContent('Passo 3 de 3');
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));
    await waitFor(() => {
      expect(readCompletedGuides()).toEqual(['follow-a-loop']);
    });
  });

  it('without a project it explains that a project comes first', async () => {
    const { user } = renderPanel([]);
    await user.click(screen.getByRole('button', { name: 'Agora não' }));
    await startGuide(user, /Acompanhar um loop/);
    expect(await coachmark('Ainda não há projeto')).toHaveTextContent('Passo 1 de 1');
  });
});

describe('guide of the tasks, walked by a person', () => {
  it('waits for the person to open the tasks and never collects for them', async () => {
    const { refreshWork, user } = renderPanel(shopStarted);
    await startGuide(user, /Ver minhas tarefas/);
    const first = await coachmark('Abra as tarefas');
    expect(first).toHaveTextContent('Passo 1 de 5');
    expect(within(first).queryByRole('button', { name: 'Próximo' })).toBeNull();

    await user.click(screen.getByRole('link', { name: 'Tarefas' }));
    const second = await coachmark('Colete os cards');
    await user.click(within(second).getByRole('button', { name: 'Próximo' }));
    const third = await coachmark('Quadro ou lista');
    await user.click(within(third).getByRole('button', { name: 'Próximo' }));
    const fourth = await coachmark('Mova um card');
    expect(fourth).toHaveTextContent('só escreve no board depois do seu sim');
    await user.click(within(fourth).getByRole('button', { name: 'Próximo' }));
    const last = await coachmark('Entregas em voo');
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));
    expect(refreshWork).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(readCompletedGuides()).toEqual(['my-tasks']);
    });
  });
});

describe('guide of several accounts, walked by a person', () => {
  it('waits for the person to open the settings and the accounts, then points at the three parts', async () => {
    const checkAccount = vi.fn<ApiClient['checkAccount']>((accountId) =>
      Promise.resolve({
        account: {
          id: accountId,
          label: '',
          configDirectory: null,
          enabled: true,
          allowedProjectIds: null,
          identity: null,
        },
        loginCommand: null,
      }),
    );
    const addAccount = vi.fn<ApiClient['addAccount']>();
    const { user } = renderPanel(shopStarted, { checkAccount, addAccount });
    await startGuide(user, /Usar mais de uma conta do Claude/);
    const first = await coachmark('Abra as configurações');
    expect(first).toHaveTextContent('Passo 1 de 5');
    await user.click(screen.getByRole('button', { name: 'Configurações' }));
    await coachmark('Abra as contas');
    await user.click(await screen.findByRole('button', { name: 'Contas do Claude' }));
    expect(await screen.findByRole('dialog', { name: 'Contas do Claude' })).toBeInTheDocument();
    const order = await coachmark('A ordem de uso');
    await user.click(within(order).getByRole('button', { name: 'Próximo' }));
    const add = await coachmark('Outra conta');
    await user.click(within(add).getByRole('button', { name: 'Próximo' }));
    const last = await coachmark('A troca automática');
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));
    expect(addAccount).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(readCompletedGuides()).toEqual(['several-accounts']);
    });
  });
});

describe('guide of what waits for the person, walked by a person', () => {
  it('points at the list on the home page and never checks the sources by itself', async () => {
    const checkPendings = vi.fn<ApiClient['checkPendings']>();
    const { user } = renderPanel(shopStarted, { checkPendings });
    await startGuide(user, /Ver o que espera você/);
    const header = await coachmark('O contador');
    expect(header).toHaveTextContent('Passo 1 de 3');
    await user.click(within(header).getByRole('button', { name: 'Próximo' }));
    const list = await coachmark('A lista');
    await user.click(within(list).getByRole('button', { name: 'Próximo' }));
    const last = await coachmark('Passe o item a um agente');
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));
    expect(checkPendings).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(readCompletedGuides()).toEqual(['what-waits']);
    });
  });
});

describe('entry guide, walked by a person who just joined the team', () => {
  it('goes through the machine, the rules of the project and where to ask, and does nothing by itself', async () => {
    const createRequest = vi.fn<ApiClient['createRequest']>();
    const { user } = renderPanel(shopStarted, { createRequest });
    await startGuide(user, /Guia de entrada/);
    const welcome = await coachmark('Bem-vindo ao painel');
    expect(welcome).toHaveTextContent('Passo 1 de 10');
    await user.click(within(welcome).getByRole('button', { name: 'Próximo' }));
    const desktopApp = await coachmark('O aplicativo, sem assinatura da Apple');
    expect(desktopApp).toHaveTextContent('Abrir mesmo assim');
    expect(desktopApp).toHaveTextContent('instale a imagem nova por cima');
    await user.click(within(desktopApp).getByRole('button', { name: 'Próximo' }));

    const openSetup = await coachmark('Abra a configuração do projeto');
    expect(within(openSetup).queryByRole('button', { name: 'Próximo' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /^Configuração/ }));

    for (const title of [
      'O que falta na sua máquina',
      'O que o projeto não deixa fazer',
      'Onde as skills acham as coisas',
      'A sua conta do Claude',
    ]) {
      await user.click(within(await coachmark(title)).getByRole('button', { name: 'Próximo' }));
    }
    const ask = await coachmark('Peça a um agente');
    expect(within(ask).getByRole('button', { name: 'Começar este guia' })).toBeVisible();
    await user.click(within(ask).getByRole('button', { name: 'Próximo' }));
    await user.click(
      within(await coachmark('O que espera você')).getByRole('button', { name: 'Próximo' }),
    );
    const last = await coachmark('Os outros guias');
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));
    expect(createRequest).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(readCompletedGuides()).toEqual(['entry-guide']);
    });
  });

  it('without a project it points at adding the folder first', async () => {
    const { user } = renderPanel([]);
    await user.click(screen.getByRole('button', { name: 'Agora não' }));
    await startGuide(user, /Guia de entrada/);
    await user.click(
      within(await coachmark('Bem-vindo ao painel')).getByRole('button', { name: 'Próximo' }),
    );
    await user.click(
      within(await coachmark('O aplicativo, sem assinatura da Apple')).getByRole('button', {
        name: 'Próximo',
      }),
    );
    const folder = await coachmark('Primeiro, a pasta do projeto');
    expect(within(folder).queryByRole('button', { name: 'Próximo' })).toBeNull();
  });
});
