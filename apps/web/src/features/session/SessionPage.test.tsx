import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent, EventEnvelope } from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore, type PanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { attentionItem, envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { SessionPage } from './SessionPage.tsx';

function userSaid(messageId: string, text: string): DomainEvent {
  return {
    type: 'message.user',
    payload: { sessionId: 's1', messageId, requestId: null, text, attachments: [] },
  };
}

function storeAfter(events: EventEnvelope[]): PanelStore {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of events) store.getState().applyEvent(event);
  return store;
}

function renderSession(history: EventEnvelope[], overrides: Partial<ApiClient> = {}) {
  const sessionEvents = vi.fn<ApiClient['sessionEvents']>().mockResolvedValue(history);
  const store = storeAfter(history);
  renderWithPanel(<SessionPage />, {
    client: fakeClient({ sessionEvents, ...overrides }),
    store,
    path: '/sessions/s1',
    routePattern: '/sessions/:sessionId',
  });
  return { sessionEvents, store, user: userEvent.setup() };
}

describe('session page', () => {
  afterEach(() => {
    restoreViewport();
  });

  it('loads the history of the session and shows it as a conversation', async () => {
    const { sessionEvents } = renderSession(
      envelopes([...shopStarted, userSaid('m1', 'Finish it')]),
    );
    const conversation = await screen.findByRole('region', { name: 'Conversa' });
    expect(await within(conversation).findByText('Finish it')).toBeInTheDocument();
    expect(sessionEvents).toHaveBeenCalledWith('s1');
  });

  it('an event that arrives after the history joins the conversation', async () => {
    const history = envelopes([...shopStarted, userSaid('m1', 'Finish it')]);
    const { store } = renderSession(history);
    await screen.findByText('Finish it');
    const [live] = envelopes([userSaid('m2', 'One more thing')], history.length + 1);
    if (!live) throw new Error('fixture without the live event');
    act(() => {
      store.getState().applyEvent(live);
    });
    expect(screen.getByText('One more thing')).toBeInTheDocument();
  });

  it('open attention of the session stays pinned above the composer without the origin', async () => {
    renderSession(
      envelopes([
        ...shopStarted,
        { type: 'attention.raised', payload: { item: attentionItem() } },
        {
          type: 'attention.raised',
          payload: { item: attentionItem({ id: 'other', sessionId: 's2', title: 'Elsewhere' }) },
        },
      ]),
    );
    const pinned = await screen.findByRole('region', { name: 'Esperando a sua resposta' });
    expect(within(pinned).getByRole('article', { name: 'Leave draft' })).toBeInTheDocument();
    expect(within(pinned).queryByRole('article', { name: 'Elsewhere' })).toBeNull();
    expect(within(pinned).queryByRole('link', { name: 'Abrir a sessão' })).toBeNull();
  });

  it('under the flow the pinned card closes to one row, and opens whole in the conversation', async () => {
    const { user } = renderSession(
      envelopes([
        ...shopStarted,
        {
          type: 'attention.raised',
          payload: { item: attentionItem({ reason: 'The review must leave the draft.' }) },
        },
      ]),
    );
    const pinned = await screen.findByRole('region', { name: 'Esperando a sua resposta' });
    expect(pinned).toHaveTextContent('Motivo do pedido');
    expect(within(pinned).queryByRole('button', { name: 'Ver o pedido' })).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Fluxo' }));
    expect(pinned).not.toHaveTextContent('Motivo do pedido');
    expect(within(pinned).getByRole('button', { name: 'Permitir' })).toBeEnabled();
    await user.click(within(pinned).getByRole('button', { name: 'Ver o pedido' }));
    expect(pinned).toHaveTextContent('Motivo do pedido');
  });

  it('coming from the inbox, the card that was asked for takes the focus', async () => {
    const history = envelopes([
      ...shopStarted,
      { type: 'attention.raised', payload: { item: attentionItem({ id: 'a1' }) } },
      {
        type: 'attention.raised',
        payload: { item: attentionItem({ id: 'a2', title: 'Merge the review' }) },
      },
    ]);
    renderWithPanel(<SessionPage />, {
      client: fakeClient({ sessionEvents: () => Promise.resolve(history) }),
      store: storeAfter(history),
      path: '/sessions/s1',
      routePattern: '/sessions/:sessionId',
      locationState: { attentionId: 'a2' },
    });
    expect(await screen.findByRole('article', { name: 'Merge the review' })).toHaveFocus();
    expect(screen.getByRole('article', { name: 'Leave draft' })).not.toHaveFocus();
  });

  it('on a phone a pinned card squeezes the composer to one line, and it grows back after', async () => {
    stubViewportNarrowerThan('sm', 'shell', 'panel');
    const history = envelopes([
      ...shopStarted,
      { type: 'attention.raised', payload: { item: attentionItem() } },
    ]);
    const { store } = renderSession(history);
    await screen.findByRole('article', { name: 'Leave draft' });
    expect(screen.getByRole('textbox', { name: 'Mensagem para o agente' })).toHaveAttribute(
      'rows',
      '1',
    );
    const [answered] = envelopes(
      [
        {
          type: 'attention.resolved',
          payload: { attentionId: 'a1', sessionId: 's1', resolution: null, reason: 'aborted' },
        },
      ],
      history.length + 1,
    );
    if (!answered) throw new Error('fixture without the resolution');
    act(() => {
      store.getState().applyEvent(answered);
    });
    expect(screen.getByRole('textbox', { name: 'Mensagem para o agente' })).toHaveAttribute(
      'rows',
      '2',
    );
  });

  it('on a wide screen a pinned card leaves the composer whole', async () => {
    renderSession(
      envelopes([...shopStarted, { type: 'attention.raised', payload: { item: attentionItem() } }]),
    );
    await screen.findByRole('article', { name: 'Leave draft' });
    expect(screen.getByRole('textbox', { name: 'Mensagem para o agente' })).toHaveAttribute(
      'rows',
      '2',
    );
  });

  it('the effort picked in the header goes with the next message, and only with it', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
    const { user } = renderSession(envelopes(shopStarted), { createRequest });
    await user.click(screen.getByRole('button', { name: /^Motor: / }));
    await user.click(screen.getByRole('menuitemradio', { name: /^max/ }));
    await user.keyboard('{Escape}');
    const field = screen.getByRole('textbox', { name: 'Mensagem para o agente' });
    await user.type(field, 'Think{Enter}');
    await waitFor(() => {
      expect(field).toHaveValue('');
    });
    await user.type(field, 'Go on{Enter}');
    expect(createRequest.mock.calls[0]?.[0]).toMatchObject({ text: 'Think', effort: 'max' });
    expect(createRequest.mock.calls[1]?.[0]).not.toHaveProperty('effort');
  });

  it('a session without open attention pins nothing', async () => {
    renderSession(envelopes(shopStarted));
    await screen.findByRole('region', { name: 'Conversa' });
    expect(screen.queryByRole('region', { name: 'Esperando a sua resposta' })).toBeNull();
  });

  it('the composer sends to the session and its project', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
    const { user } = renderSession(envelopes(shopStarted), { createRequest });
    await user.type(screen.getByRole('textbox', { name: 'Mensagem para o agente' }), 'Go{Enter}');
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p1', target: { kind: 'session', sessionId: 's1' } }),
    );
  });

  it('the priority of the message is offered only while the session works', async () => {
    const { store } = renderSession(envelopes(shopStarted));
    await screen.findByRole('region', { name: 'Conversa' });
    expect(screen.queryByRole('combobox', { name: 'Quando entregar' })).toBeNull();
    const [working] = envelopes(
      [{ type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } }],
      10,
    );
    if (!working) throw new Error('fixture without the state change');
    act(() => {
      store.getState().applyEvent(working);
    });
    expect(screen.getByRole('combobox', { name: 'Quando entregar' })).toBeInTheDocument();
  });

  it('the panel beside the conversation shows the steps tab first', async () => {
    renderSession(envelopes(shopStarted));
    const panel = await screen.findByRole('complementary', { name: 'Painel da sessão' });
    expect(within(panel).getByRole('tab', { name: 'Passos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      within(panel)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Passos', 'Agentes', 'Entregáveis', 'Detalhes']);
  });

  it('a session the panel does not know says that it was not found', async () => {
    const store = storeAfter([]);
    renderWithPanel(<SessionPage />, {
      client: fakeClient({ sessionEvents: () => Promise.resolve([]) }),
      store,
      path: '/sessions/missing',
      routePattern: '/sessions/:sessionId',
    });
    expect(await screen.findByText('Sessão não encontrada')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para o início' })).toHaveAttribute('href', '/');
  });

  it('a history that fails to load shows the error and loads on retry', async () => {
    const history = envelopes([...shopStarted, userSaid('m1', 'Finish it')]);
    const sessionEvents = vi
      .fn<ApiClient['sessionEvents']>()
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'The log is locked.'))
      .mockResolvedValue(history);
    const { user } = renderSession(history, { sessionEvents });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não deu para carregar a conversa.');
    await user.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Finish it')).toBeInTheDocument();
  });

  it('on a narrow viewport the panel opens as a dialog from the header', async () => {
    stubViewportNarrowerThan('shell', 'panel');
    const { user } = renderSession(envelopes(shopStarted));
    await screen.findByRole('region', { name: 'Conversa' });
    expect(screen.queryByRole('complementary', { name: 'Painel da sessão' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Abrir o painel da sessão' }));
    const dialog = screen.getByRole('dialog', { name: 'Painel da sessão' });
    expect(within(dialog).getByRole('tab', { name: 'Passos' })).toBeInTheDocument();
  });

  it('the tab chosen in the panel dialog is kept when it opens again', async () => {
    stubViewportNarrowerThan('shell', 'panel');
    const { user } = renderSession(envelopes(shopStarted));
    await screen.findByRole('region', { name: 'Conversa' });
    await user.click(screen.getByRole('button', { name: 'Abrir o painel da sessão' }));
    await user.click(screen.getByRole('tab', { name: 'Detalhes' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Abrir o painel da sessão' }));
    expect(screen.getByRole('tab', { name: 'Detalhes' })).toHaveAttribute('aria-selected', 'true');
  });

  it('on a wide viewport the header offers no button for the panel', async () => {
    stubViewportNarrowerThan();
    renderSession(envelopes(shopStarted));
    await screen.findByRole('complementary', { name: 'Painel da sessão' });
    expect(screen.queryByRole('button', { name: 'Abrir o painel da sessão' })).toBeNull();
  });
});
