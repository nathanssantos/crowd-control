import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent } from '@crowd-control/protocol';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import type { ApiClient } from '../../api/client.ts';
import { prepareForGuide } from '../../guides/signals.ts';
import { PanelContext } from '../../panelContext.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { attentionItem, envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { AppShell } from './AppShell.tsx';
import { useShellActions } from './shellActions.ts';

function PlaceOfProject({ kind }: { kind: string }) {
  const { projectId } = useParams();
  return (
    <p>
      {kind} of {projectId}
    </p>
  );
}

function TasksOfTheTest() {
  const { openRequestDialog } = useShellActions();
  return (
    <>
      <p>tasks of the test</p>
      <button
        type="button"
        onClick={() => {
          openRequestDialog({ projectId: 'p2', text: 'SHOP-3 — Supplier screen' });
        }}
      >
        hand SHOP-3 to an agent
      </button>
    </>
  );
}

function renderShell(events: DomainEvent[] = shopStarted, overrides: Partial<ApiClient> = {}) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes(events)) store.getState().applyEvent(event);
  const client = fakeClient({
    directories: () => Promise.resolve({ path: '/home/dev', parent: '/home', entries: [] }),
    ...overrides,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PanelContext value={{ client, store }}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<p>home of the test</p>} />
              <Route path="sessions/:sessionId" element={<p>session of the test</p>} />
              <Route path="projects/:projectId/loops" element={<PlaceOfProject kind="loops" />} />
              <Route path="projects/:projectId/setup" element={<PlaceOfProject kind="setup" />} />
              <Route path="work" element={<TasksOfTheTest />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </PanelContext>
    </QueryClientProvider>,
  );
  return { store, user: userEvent.setup() };
}

describe('app shell', () => {
  afterEach(() => {
    restoreViewport();
  });

  it('Cmd+K opens the new request dialog from any screen', () => {
    renderShell();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog', { name: 'Novo pedido' })).toBeInTheDocument();
  });

  it('Ctrl+K opens the new request dialog too', () => {
    renderShell();
    fireEvent.keyDown(window, { key: 'K', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Novo pedido' })).toBeInTheDocument();
  });

  it('K alone opens nothing', () => {
    renderShell();
    fireEvent.keyDown(window, { key: 'k' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the new request button opens the dialog and Escape closes it', async () => {
    const { user } = renderShell();
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    expect(screen.getByRole('dialog', { name: 'Novo pedido' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the sidebar lists the projects with the state of the project agent', () => {
    renderShell([
      ...shopStarted,
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
    ]);
    const navigation = screen.getByRole('navigation', { name: 'Navegação' });
    const project = within(navigation).getByRole('link', { name: /Shop/ });
    expect(project).toHaveAttribute('href', '/sessions/s1');
    expect(project).toHaveTextContent('Trabalhando');
    expect(project).toHaveTextContent('Agente do projeto');
    expect(project).not.toHaveTextContent('esforço');
    expect(project).not.toHaveTextContent('não informado');
  });

  it('the name of a project has its own line, whole, with the state and the background work below', () => {
    renderShell([
      ...shopStarted,
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
      ...['t1', 't2'].map((taskId): DomainEvent => ({
        type: 'background.started',
        payload: {
          sessionId: 's1',
          taskId,
          toolUseId: null,
          description: 'gate',
          taskType: null,
        },
      })),
    ]);
    const navigation = screen.getByRole('navigation', { name: 'Navegação' });
    const name = within(navigation).getByText('Shop');
    expect(name).not.toHaveClass('truncate');
    expect(name.parentElement).toHaveTextContent(/^Shop$/);
    expect(within(navigation).getByText('Trabalhando').parentElement).toHaveTextContent(
      /^Trabalhando2 em segundo plano$/,
    );
  });

  it('the sidebar shows the engine asked for while the agent has not confirmed it', () => {
    renderShell([
      ...shopStarted,
      {
        type: 'session.engine_chosen',
        payload: { sessionId: 's1', profile: 'complex', model: 'opus', effort: 'xhigh' },
      },
    ]);
    const navigation = screen.getByRole('navigation', { name: 'Navegação' });
    const project = within(navigation).getByRole('link', { name: /Shop/ });
    expect(project).toHaveTextContent('opus');
    expect(project).toHaveTextContent('esforço xhigh (previsto)');
  });

  it('a project that never had a session says so and links nowhere', () => {
    renderShell([
      {
        type: 'project.registered',
        payload: {
          project: { id: 'p1', name: 'Shop', path: '/repos/shop', createdAt: FIXTURE_TIME },
        },
      },
    ]);
    const navigation = screen.getByRole('navigation', { name: 'Navegação' });
    expect(within(navigation).getByText('Sem conversa ainda')).toBeInTheDocument();
    expect(within(navigation).queryByRole('link', { name: /Shop/ })).toBeNull();
  });

  it('a panel without projects says so in the sidebar', () => {
    renderShell([]);
    expect(screen.getByText('Nenhum projeto ainda.')).toBeInTheDocument();
  });

  it('the add project button opens the folder browser', async () => {
    const { user } = renderShell();
    await user.click(screen.getByRole('button', { name: 'Adicionar projeto' }));
    expect(await screen.findByRole('dialog', { name: 'Adicionar projeto' })).toBeInTheDocument();
  });

  it('the request dialog of a panel without projects leads to the folder browser', async () => {
    const { user } = renderShell([]);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const dialog = screen.getByRole('dialog', { name: 'Novo pedido' });
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar projeto' }));
    expect(await screen.findByRole('dialog', { name: 'Adicionar projeto' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Novo pedido' })).toBeNull();
  });

  it('the top bar says how many items wait, on a button that opens them', async () => {
    const { user } = renderShell([
      ...shopStarted,
      { type: 'attention.raised', payload: { item: attentionItem({ id: 'a1' }) } },
      { type: 'attention.raised', payload: { item: attentionItem({ id: 'a2' }) } },
    ]);
    const banner = screen.getByRole('banner');
    await user.click(within(banner).getByRole('button', { name: '2 pendências esperam você' }));
    expect(screen.getByRole('dialog', { name: 'Precisa de você' })).toBeInTheDocument();
  });

  it('one waiting item is counted in the singular', () => {
    renderShell([...shopStarted, { type: 'attention.raised', payload: { item: attentionItem() } }]);
    expect(screen.getByRole('button', { name: '1 pendência espera você' })).toBeInTheDocument();
  });

  it('without waiting items the counter says that nothing waits', () => {
    renderShell();
    expect(screen.getByText('Nada espera você')).toBeInTheDocument();
  });

  it('a dropped connection is announced above the content', () => {
    const { store } = renderShell();
    expect(screen.queryByRole('status')).toBeNull();
    act(() => {
      store.getState().setConnection('reconnecting');
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sem conexão com o serviço. Tentando de novo…',
    );
  });

  it('the home link of the sidebar is marked as the current page', () => {
    renderShell();
    expect(screen.getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
  });

  it('the sidebar stays beside the content on a wide viewport, with no menu button', () => {
    stubViewportNarrowerThan();
    renderShell();
    expect(screen.getByRole('navigation', { name: 'Navegação' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abrir o menu' })).toBeNull();
  });

  it('on a narrow viewport the sidebar becomes a drawer opened by the menu button', async () => {
    stubViewportNarrowerThan('shell');
    const { user } = renderShell();
    expect(screen.queryByRole('navigation', { name: 'Navegação' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Abrir o menu' }));
    const drawer = screen.getByRole('dialog', { name: 'Crowd Control' });
    expect(within(drawer).getByRole('link', { name: /Shop/ })).toBeInTheDocument();
  });

  it('a guide opens the drawer for a step in it and closes it for a step in the header', async () => {
    stubViewportNarrowerThan('shell');
    renderShell();
    act(() => {
      prepareForGuide('open-sidebar');
    });
    expect(screen.getByRole('dialog', { name: 'Crowd Control' })).toBeInTheDocument();
    act(() => {
      prepareForGuide('close-sidebar');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Crowd Control' })).toBeNull();
    });
  });

  it('following a link of the drawer closes it', async () => {
    stubViewportNarrowerThan('shell');
    const { user } = renderShell();
    await user.click(screen.getByRole('button', { name: 'Abrir o menu' }));
    await user.click(screen.getByRole('link', { name: /Shop/ }));
    expect(screen.getByText('session of the test')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('adding a project from the drawer closes it and opens the folder browser', async () => {
    stubViewportNarrowerThan('shell');
    const { user } = renderShell();
    await user.click(screen.getByRole('button', { name: 'Abrir o menu' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar projeto' }));
    expect(await screen.findByRole('dialog', { name: 'Adicionar projeto' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Crowd Control' })).toBeNull();
  });

  it('each project has a menu with its conversations and the way to remove it', async () => {
    const { user } = renderShell();
    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Conversas/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Remover projeto/ })).toBeInTheDocument();
  });

  it('the project menu leads to the loops and to the setup of that project', async () => {
    const { user } = renderShell();
    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /^Loops/ }));
    expect(screen.getByText('loops of p1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /^Configuração/ }));
    expect(screen.getByText('setup of p1')).toBeInTheDocument();
  });

  it('the sidebar leads to the tasks, and marks them as the current page there', async () => {
    const { user } = renderShell();
    const tasks = screen.getByRole('link', { name: 'Tarefas' });
    expect(tasks).not.toHaveAttribute('aria-current');
    await user.click(tasks);
    expect(screen.getByText('tasks of the test')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');
  });

  it('a screen can open the new request with a project and a text already in it', async () => {
    const { user } = renderShell([
      ...shopStarted,
      {
        type: 'project.registered',
        payload: {
          project: { id: 'p2', name: 'Warehouse', path: '/repos/wh', createdAt: FIXTURE_TIME },
        },
      },
    ]);
    await user.click(screen.getByRole('link', { name: 'Tarefas' }));
    await user.click(screen.getByRole('button', { name: 'hand SHOP-3 to an agent' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo pedido' });
    expect(within(dialog).getByRole('textbox', { name: 'Pedido' })).toHaveValue(
      'SHOP-3 — Supplier screen',
    );
    expect(within(dialog).getByRole('combobox', { name: 'Projeto' })).toHaveTextContent(
      'Warehouse',
    );
  });

  it('the conversations entry opens the history of that project', async () => {
    const conversations = vi.fn<ApiClient['conversations']>().mockResolvedValue([]);
    const { user } = renderShell(shopStarted, { conversations });
    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /Conversas/ }));
    expect(screen.getByRole('dialog', { name: 'Histórico de conversas' })).toBeInTheDocument();
    expect(conversations).toHaveBeenCalledWith('p1');
  });

  it('the remove entry asks before removing, and removes that project', async () => {
    const removeProject = vi.fn<ApiClient['removeProject']>().mockResolvedValue(undefined);
    const { user } = renderShell(shopStarted, { removeProject });
    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /Remover projeto/ }));
    const dialog = screen.getByRole('dialog', { name: 'Remover projeto' });
    expect(removeProject).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Remover do painel' }));
    expect(removeProject).toHaveBeenCalledWith('p1');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Remover projeto' })).toBeNull();
    });
  });

  it('on a narrow viewport the project menu closes the drawer before opening the history', async () => {
    stubViewportNarrowerThan('shell');
    const { user } = renderShell(shopStarted, { conversations: () => Promise.resolve([]) });
    await user.click(screen.getByRole('button', { name: 'Abrir o menu' }));
    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /Conversas/ }));
    expect(screen.getByRole('dialog', { name: 'Histórico de conversas' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Crowd Control' })).toBeNull();
  });

  it('the top bar has the alerts toggle and the settings', () => {
    renderShell();
    expect(screen.getByRole('button', { name: 'Avisos sonoros e notificações' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeInTheDocument();
  });

  it('the name of the new request button stays the same on a narrow viewport', () => {
    stubViewportNarrowerThan('shell');
    renderShell();
    expect(screen.getByRole('button', { name: /^Novo pedido/ })).toBeInTheDocument();
  });
});
