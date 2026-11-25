import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent } from '@crowd-control/protocol';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { ApiClient } from '../api/client.ts';
import { AppShell } from '../features/shell/AppShell.tsx';
import { PanelContext } from '../panelContext.ts';
import { createPanelStore } from '../store/panelStore.ts';
import { fakeClient } from '../testing/fakeClient.ts';
import { envelopes, shopStarted } from '../testing/fixtures.ts';
import { GUIDES } from './catalog.ts';
import { HelpMenu } from './HelpMenu.tsx';
import { readCompletedGuides, rememberCompletedGuides } from './progress.ts';

function renderShell(events: DomainEvent[], overrides: Partial<ApiClient> = {}) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes(events)) store.getState().applyEvent(event);
  const createRequest = vi
    .fn<ApiClient['createRequest']>()
    .mockResolvedValue({ requestId: 'r9', sessionId: 's9' });
  const client = fakeClient({
    createRequest,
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
            </Route>
          </Routes>
        </MemoryRouter>
      </PanelContext>
    </QueryClientProvider>,
  );
  return { createRequest, user: userEvent.setup({ pointerEventsCheck: 0 }) };
}

function coachmark(title: string): HTMLElement {
  return screen.getByRole('dialog', { name: title });
}

afterEach(() => {
  window.localStorage.clear();
});

describe('help menu', () => {
  it('lists every guide with its description, and the keyboard shortcuts', async () => {
    render(<HelpMenu completed={[]} onStart={vi.fn<(guideId: string) => void>()} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('O que você quer fazer?')).toBeInTheDocument();
    for (const guide of GUIDES) {
      expect(
        within(menu).getByRole('menuitem', { name: new RegExp(`^${guide.title}`) }),
      ).toHaveTextContent(guide.description);
    }
    expect(within(menu).getByRole('menuitem', { name: 'Atalhos de teclado' })).toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitem', { name: 'Rever os primeiros passos' }),
    ).toBeInTheDocument();
  });

  it('marks only the guides already completed', async () => {
    render(<HelpMenu completed={['ask-an-agent']} onStart={vi.fn<(guideId: string) => void>()} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    expect(screen.getByRole('menuitem', { name: /Pedir algo a um agente/ })).toHaveTextContent(
      'Feito',
    );
    expect(screen.getByRole('menuitem', { name: /Acompanhar o trabalho/ })).not.toHaveTextContent(
      'Feito',
    );
  });

  it('choosing a guide starts it, and reviewing the first steps starts that guide', async () => {
    const onStart = vi.fn<(guideId: string) => void>();
    render(<HelpMenu completed={[]} onStart={onStart} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Acompanhar o trabalho/ }));
    expect(onStart).toHaveBeenLastCalledWith('follow-the-work');
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: 'Rever os primeiros passos' }));
    expect(onStart).toHaveBeenLastCalledWith('first-steps');
  });

  it('the keyboard shortcuts open in a dialog', async () => {
    render(<HelpMenu completed={[]} onStart={vi.fn<(guideId: string) => void>()} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: 'Atalhos de teclado' }));
    const dialog = await screen.findByRole('dialog', { name: 'Atalhos de teclado' });
    expect(dialog).toHaveTextContent('Abrir o novo pedido, de qualquer tela');
  });
});

describe('progress of the guides', () => {
  it('remembers the completed guides', () => {
    rememberCompletedGuides(['a', 'b']);
    expect(readCompletedGuides()).toEqual(['a', 'b']);
  });

  it('reads nothing completed from an empty or broken record', () => {
    expect(readCompletedGuides()).toEqual([]);
    window.localStorage.setItem('crowd-control:guides-completed', '{not json');
    expect(readCompletedGuides()).toEqual([]);
    window.localStorage.setItem('crowd-control:guides-completed', '{"a":1}');
    expect(readCompletedGuides()).toEqual([]);
  });
});

describe('first steps offer', () => {
  it('is offered by itself when no project is registered', () => {
    renderShell([]);
    const offer = screen.getByRole('dialog', { name: 'Primeiros passos' });
    expect(within(offer).getByRole('button', { name: 'Começar o guia' })).toBeInTheDocument();
  });

  it('is not offered when there is a project', () => {
    renderShell(shopStarted);
    expect(screen.queryByRole('dialog', { name: 'Primeiros passos' })).toBeNull();
  });

  it('once dismissed it does not come back', async () => {
    const { user } = renderShell([]);
    await user.click(screen.getByRole('button', { name: 'Agora não' }));
    expect(screen.queryByRole('dialog', { name: 'Primeiros passos' })).toBeNull();
    expect(window.localStorage.getItem('crowd-control:first-steps-dismissed')).toBe('1');
  });

  it('a dismissal from before is respected', () => {
    window.localStorage.setItem('crowd-control:first-steps-dismissed', '1');
    renderShell([]);
    expect(screen.queryByRole('dialog', { name: 'Primeiros passos' })).toBeNull();
  });

  it('accepting it starts the guide at the step of adding a project', async () => {
    const { user } = renderShell([]);
    await user.click(screen.getByRole('button', { name: 'Começar o guia' }));
    expect(coachmark('Comece por um projeto')).toHaveTextContent('Passo 1 de 7');
    expect(screen.queryByRole('dialog', { name: 'Primeiros passos' })).toBeNull();
  });
});

describe('guide of asking an agent, walked by a person', () => {
  it('advances only as the person does each thing, and never sends by itself', async () => {
    const { createRequest, user } = renderShell(shopStarted);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Pedir algo a um agente/ }));

    const first = coachmark('Abra o novo pedido');
    expect(first).toHaveTextContent('Passo 1 de 6');
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('Abra o novo pedido');
    expect(within(first).queryByRole('button', { name: 'Próximo' })).toBeNull();
    expect(within(first).queryByRole('button', { name: 'Voltar' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    expect(coachmark('Escreva a instrução')).toHaveTextContent('Passo 2 de 6');
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('Escreva a instrução');

    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Finish this');
    const attach = coachmark('Anexe um print, se ajudar');
    expect(attach).toHaveTextContent('Passo 3 de 6');
    await user.click(within(attach).getByRole('button', { name: 'Pular' }));

    const destination = coachmark('Escolha o projeto e o destino');
    await user.click(within(destination).getByRole('button', { name: 'Voltar' }));
    await user.click(
      within(coachmark('Anexe um print, se ajudar')).getByRole('button', { name: 'Pular' }),
    );
    await user.click(
      within(coachmark('Escolha o projeto e o destino')).getByRole('button', { name: 'Próximo' }),
    );

    expect(coachmark('Envie o pedido')).toHaveTextContent('Passo 5 de 6');
    expect(createRequest).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Enviar/ }));
    expect(createRequest).toHaveBeenCalledTimes(1);

    const last = await screen.findByRole('dialog', { name: 'Acompanhe por aqui' });
    expect(await screen.findByText('session of the test')).toBeInTheDocument();
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readCompletedGuides()).toEqual(['ask-an-agent']);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Ajuda e guias' })).toHaveFocus();
    });
  });

  it('Escape leaves the guide without recording it', async () => {
    const { user } = renderShell(shopStarted);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Pedir algo a um agente/ }));
    expect(coachmark('Abra o novo pedido')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readCompletedGuides()).toEqual([]);
  });

  it('leaving by the button ends the guide', async () => {
    const { user } = renderShell(shopStarted);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Trocar o tema/ }));
    await user.click(within(coachmark('O tema')).getByRole('button', { name: 'Sair do guia' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a guide that needs a session explains and offers the guide of asking when there is none', async () => {
    const { user } = renderShell([shopStarted[0]!]);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Acompanhar o trabalho/ }));
    const empty = coachmark('Ainda não há sessão');
    expect(empty).toHaveTextContent('Passo 1 de 1');
    await user.click(within(empty).getByRole('button', { name: 'Começar este guia' }));
    expect(coachmark('Abra o novo pedido')).toBeInTheDocument();
  });

  it('a guide of a session goes to the session that is busy', async () => {
    const { user } = renderShell(shopStarted);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Acompanhar o trabalho/ }));
    expect(coachmark('A conversa')).toHaveTextContent('Passo 1 de 4');
    expect(await screen.findByText('session of the test')).toBeInTheDocument();
  });

  it('a step whose target never shows up falls back to its text and can move on', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user } = renderShell(shopStarted);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Interromper e continuar/ }));
    const step = coachmark('Interromper');
    expect(step).toHaveTextContent('Passo 1 de 2');
    await vi.advanceTimersByTimeAsync(3100);
    expect(document.querySelector('[data-guide-cutout]')).toBeNull();
    await user.click(within(coachmark('Interromper')).getByRole('button', { name: 'Próximo' }));
    expect(coachmark('Dizer o que vem depois')).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('ending a guide under an open dialog leaves the focus inside that dialog', async () => {
    const { user } = renderShell(shopStarted);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Pedir algo a um agente/ }));
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await user.click(
      within(coachmark('Escreva a instrução')).getByRole('button', { name: 'Sair do guia' }),
    );
    const request = screen.getByRole('dialog', { name: 'Novo pedido' });
    await waitFor(() => {
      expect(request.contains(document.activeElement)).toBe(true);
    });
    expect(screen.getByRole('button', { name: 'Ajuda e guias', hidden: true })).not.toHaveFocus();
  });
});

describe('guide of resuming an old conversation, walked by a person', () => {
  const supplierForm = {
    claudeSessionId: 'c1',
    title: 'Supplier form',
    firstPrompt: 'Fix the supplier form',
    lastModifiedAt: '2026-11-20T12:00:00.000Z',
    createdAt: null,
    gitBranch: null,
    sizeBytes: null,
    recentlyActive: false,
    adoptedSessionId: null,
  };

  it('points at each step and only the person opens the conversation', async () => {
    const adoptConversation = vi
      .fn<ApiClient['adoptConversation']>()
      .mockResolvedValue({ sessionId: 's9' });
    const { user } = renderShell(shopStarted, {
      conversations: () => Promise.resolve([supplierForm]),
      adoptConversation,
    });
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Retomar uma conversa antiga/ }));

    const first = coachmark('Abra as opções do projeto');
    expect(first).toHaveTextContent('Passo 1 de 4');
    expect(within(first).queryByRole('button', { name: 'Próximo' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Opções de Shop' }));
    await user.click(screen.getByRole('menuitem', { name: /Conversas/ }));
    expect(await screen.findByRole('dialog', { name: 'Escolha a conversa' })).toHaveTextContent(
      'Passo 2 de 4',
    );

    await user.click(await screen.findByRole('radio', { name: 'Supplier form' }));
    const mode = coachmark('Continuar ou copiar');
    await user.click(within(mode).getByRole('button', { name: 'Próximo' }));

    expect(coachmark('Abra no painel')).toHaveTextContent('Passo 4 de 4');
    expect(adoptConversation).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Abrir no painel' }));
    expect(await screen.findByText('session of the test')).toBeInTheDocument();
    expect(adoptConversation).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(readCompletedGuides()).toEqual(['resume-conversation']);
    });
  });

  it('without a project it explains that a project comes first', async () => {
    const { user } = renderShell([]);
    await user.click(screen.getByRole('button', { name: 'Agora não' }));
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Retomar uma conversa antiga/ }));
    expect(coachmark('Ainda não há projeto')).toHaveTextContent('Passo 1 de 1');
  });
});

describe('guide of the automatic mode, walked by a person', () => {
  it('waits for the person to open the settings and to choose the mode', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockImplementation((body) => Promise.resolve({ ...emptyWorkspace().settings, ...body }));
    const { user } = renderShell(shopStarted, { updateSettings });
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Deixar os agentes no automático/ }));

    expect(coachmark('Abra as configurações')).toHaveTextContent('Passo 1 de 3');
    await user.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(coachmark('Escolha o modo automático')).toHaveTextContent('Passo 2 de 3');
    expect(updateSettings).not.toHaveBeenCalled();

    await user.click(screen.getByRole('combobox', { name: 'Modo padrão dos agentes' }));
    await user.click(screen.getByRole('option', { name: 'Automático' }));
    expect(updateSettings).toHaveBeenCalledWith({ defaultPermissionMode: 'auto' });

    const last = await screen.findByRole('dialog', { name: 'O que for barrado chega aqui' });
    expect(last).toHaveTextContent('Passo 3 de 3');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Configurações' })).toBeNull();
    });
    await user.click(within(last).getByRole('button', { name: 'Concluir' }));
    expect(readCompletedGuides()).toEqual(['automatic-mode']);
  });

  it('a person already on the automatic mode can skip the choice', async () => {
    const { user } = renderShell(shopStarted);
    await user.click(screen.getByRole('button', { name: 'Ajuda e guias' }));
    await user.click(screen.getByRole('menuitem', { name: /Deixar os agentes no automático/ }));
    await user.click(screen.getByRole('button', { name: 'Configurações' }));
    await user.click(
      within(coachmark('Escolha o modo automático')).getByRole('button', { name: 'Pular' }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'O que for barrado chega aqui' }),
    ).toBeVisible();
  });
});
