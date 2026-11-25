import type { DomainEvent, RequestState } from '@crowd-control/protocol';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { attentionItem, envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { HomePage } from './HomePage.tsx';

function request(id: string, minute: number, state: RequestState | null): DomainEvent[] {
  const createdAt = new Date(Date.parse(FIXTURE_TIME) + minute * 60000).toISOString();
  const created: DomainEvent = {
    type: 'request.created',
    payload: {
      request: {
        id,
        projectId: 'p1',
        sessionId: 's1',
        text: `request ${id}`,
        attachments:
          id === 'with-print'
            ? [{ id: 'att1', name: 'print.png', mediaType: 'image/png', size: 10 }]
            : [],
        createdAt,
      },
    },
  };
  return state === null
    ? [created]
    : [created, { type: 'request.state_changed', payload: { requestId: id, state } }];
}

function renderHome(
  events: DomainEvent[],
  work: ApiClient['work'] = () => Promise.resolve({ available: false, snapshot: null }),
  overrides: Partial<ApiClient> = {},
) {
  const store = createPanelStore();
  for (const event of envelopes(events)) store.getState().applyEvent(event);
  const actions = shellActionsOfTheTest();
  renderWithPanel(
    <ShellActionsContext value={actions}>
      <HomePage />
    </ShellActionsContext>,
    { store, client: fakeClient({ work, ...overrides }) },
  );
  return actions;
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

describe('home page', () => {
  it('shows what needs the person first, then the requests, then the sessions', () => {
    renderHome(shopStarted);
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Precisa de você', 'Pedidos em andamento', 'Sessões']);
  });

  it('an empty panel explains each section', () => {
    renderHome([]);
    expect(within(section('Precisa de você')).getByText('Nada espera você agora')).toBeVisible();
    expect(
      within(section('Precisa de você')).queryByText(
        'Pergunta de agente e pedido de permissão aparecem aqui.',
      ),
    ).toBeNull();
    expect(within(section('Pedidos em andamento')).getByText('Nenhum pedido ainda')).toBeVisible();
    expect(within(section('Sessões')).getByText('Nenhuma sessão ainda')).toBeVisible();
  });

  it('with nothing waiting, the section shrinks to its name and one quiet line', () => {
    renderHome(shopStarted);
    const waiting = section('Precisa de você');
    expect(waiting).toHaveTextContent(
      /^Precisa de vocêNada espera você agoraConferir as fontes agora$/,
    );
    expect(within(waiting).queryByRole('article')).toBeNull();
  });

  it('the tasks of the last collection come between what waits and the requests', async () => {
    renderHome(shopStarted, () =>
      Promise.resolve({
        available: true,
        snapshot: {
          collectedAt: FIXTURE_TIME,
          board: { name: null, columns: [] },
          items: [],
          reviews: [],
          sources: { tasks: { state: 'ok' }, code: { state: 'ok' } },
        },
      }),
    );
    expect(await screen.findByRole('link', { name: 'Shop: 0 cards' })).toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual([
      'Precisa de você',
      'Todos os projetos',
      'Tarefas',
      'Pedidos em andamento',
      'Sessões',
    ]);
  });

  it('open attention items appear oldest first and can be answered in place', () => {
    renderHome([
      ...shopStarted,
      {
        type: 'attention.raised',
        payload: {
          item: attentionItem({
            id: 'late',
            title: 'Merge',
            createdAt: '2026-11-25T12:05:00.000Z',
          }),
        },
      },
      {
        type: 'attention.raised',
        payload: {
          item: attentionItem({ id: 'early', title: 'Leave draft', createdAt: FIXTURE_TIME }),
        },
      },
    ]);
    const cards = within(section('Precisa de você')).getAllByRole('article');
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual(['Leave draft', 'Merge']);
    expect(within(cards[0]!).getByRole('button', { name: 'Permitir' })).toBeEnabled();
  });

  it('a resolved attention item leaves the page', () => {
    renderHome([
      ...shopStarted,
      { type: 'attention.raised', payload: { item: attentionItem() } },
      {
        type: 'attention.resolved',
        payload: { attentionId: 'a1', sessionId: 's1', resolution: null, reason: 'aborted' },
      },
    ]);
    expect(within(section('Precisa de você')).queryByRole('article')).toBeNull();
  });

  it('requests still open come first and only the five most recent finished ones follow', () => {
    renderHome([
      ...shopStarted,
      ...request('done-1', 1, 'done'),
      ...request('done-2', 2, 'done'),
      ...request('failed-3', 3, 'failed'),
      ...request('cancelled-4', 4, 'cancelled'),
      ...request('done-5', 5, 'done'),
      ...request('done-6', 6, 'done'),
      ...request('queued-7', 7, null),
      ...request('running-8', 8, 'running'),
      ...request('waiting-9', 9, 'waiting'),
    ]);
    const texts = within(section('Pedidos em andamento'))
      .getAllByText(/^request /)
      .map((text) => text.textContent);
    expect(texts).toEqual([
      'request waiting-9',
      'request running-8',
      'request queued-7',
      'request done-6',
      'request done-5',
      'request cancelled-4',
      'request failed-3',
      'request done-2',
    ]);
  });

  it('a request card shows its state, its project, its attachment and the way to the session', () => {
    renderHome([...shopStarted, ...request('with-print', 1, 'waiting')]);
    const [card] = within(section('Pedidos em andamento')).getAllByRole('listitem');
    if (!card) throw new Error('the section rendered no request card');
    expect(within(card).getByText('Espera você')).toBeInTheDocument();
    expect(within(card).getByText('Shop')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Ver print.png maior' })).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Abrir a sessão' })).toHaveAttribute(
      'href',
      '/sessions/s1',
    );
  });

  it('a request in progress says when its agent expects to finish, and a finished one does not', () => {
    const estimated: DomainEvent = {
      type: 'session.estimated',
      payload: { sessionId: 's1', minutes: 30, note: 'Gate and review.' },
    };
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(FIXTURE_TIME) });
    renderHome([
      ...shopStarted,
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
      ...request('running', 1, 'running'),
      ...request('done', 0, 'done'),
      estimated,
    ]);
    const cards = within(section('Pedidos em andamento')).getAllByRole('listitem');
    const running = cards.find((card) => card.textContent.includes('request running'));
    const done = cards.find((card) => card.textContent.includes('request done'));
    expect(running).toHaveTextContent(/Previsão do agente: \d{2}:\d{2} \(Gate and review\.\)/);
    expect(done).not.toHaveTextContent('Previsão do agente');
    vi.useRealTimers();
  });

  it('a request card shows the task profile of its session', () => {
    renderHome([
      ...shopStarted,
      ...request('simple-one', 1, 'running'),
      {
        type: 'session.engine_chosen',
        payload: { sessionId: 's1', profile: 'simple', model: 'opus', effort: 'medium' },
      },
    ]);
    const [card] = within(section('Pedidos em andamento')).getAllByRole('listitem');
    if (!card) throw new Error('the section rendered no request card');
    expect(within(card).getByText('Simples')).toBeInTheDocument();
  });

  it('a request of a session on an engine of its own shows the model and the effort', () => {
    renderHome([
      ...shopStarted,
      ...request('custom-one', 1, 'running'),
      {
        type: 'session.engine_chosen',
        payload: { sessionId: 's1', profile: 'custom', model: 'opus', effort: 'max' },
      },
    ]);
    const [card] = within(section('Pedidos em andamento')).getAllByRole('listitem');
    if (!card) throw new Error('the section rendered no request card');
    expect(within(card).getByText('opus · max')).toBeInTheDocument();
    expect(within(card).queryByText('Personalizado')).toBeNull();
  });

  it('a request of a session that never chose a profile shows no profile', () => {
    renderHome([...shopStarted, ...request('plain', 1, 'running')]);
    const [card] = within(section('Pedidos em andamento')).getAllByRole('listitem');
    if (!card) throw new Error('the section rendered no request card');
    expect(within(card).queryByText('Complexa')).toBeNull();
    expect(within(card).queryByText('Simples')).toBeNull();
  });

  it('a removed project takes its sessions, its requests and what waited away', () => {
    renderHome([
      ...shopStarted,
      ...request('gone', 1, 'waiting'),
      { type: 'attention.raised', payload: { item: attentionItem() } },
      { type: 'project.removed', payload: { projectId: 'p1' } },
    ]);
    expect(screen.getByText('Nada espera você agora')).toBeInTheDocument();
    expect(screen.getByText('Nenhum pedido ainda')).toBeInTheDocument();
    expect(screen.getByText('Nenhuma sessão ainda')).toBeInTheDocument();
  });

  it('a session and a request of a project the panel never heard of show without a project', () => {
    renderHome([
      {
        type: 'session.started',
        payload: {
          sessionId: 's1',
          projectId: 'unknown',
          title: 'Orphan session',
          main: true,
          startedAt: FIXTURE_TIME,
        },
      },
      {
        type: 'request.created',
        payload: {
          request: {
            id: 'orphan',
            projectId: 'unknown',
            sessionId: 's1',
            text: 'request of nowhere',
            attachments: [],
            createdAt: FIXTURE_TIME,
          },
        },
      },
    ]);
    expect(screen.getByText('request of nowhere')).toBeInTheDocument();
    expect(screen.getByText('Nenhuma sessão ainda')).toBeInTheDocument();
    expect(screen.queryByText('Orphan session')).toBeNull();
  });

  it('sessions are grouped by project with the project agent first', () => {
    renderHome([
      ...shopStarted,
      {
        type: 'session.started',
        payload: {
          sessionId: 's2',
          projectId: 'p1',
          title: 'Side task',
          main: false,
          startedAt: FIXTURE_TIME,
        },
      },
      {
        type: 'message.user',
        payload: { sessionId: 's2', messageId: 'm1', requestId: null, text: 'hi', attachments: [] },
      },
    ]);
    const group = within(section('Sessões'));
    expect(group.getByRole('heading', { name: 'Shop' })).toBeInTheDocument();
    const rows = group.getAllByRole('link');
    expect(rows[0]!).toHaveAttribute('href', '/sessions/s1');
    expect(rows[0]!).toHaveTextContent('Agente do projeto');
    expect(rows[0]!).toHaveTextContent('Sem mensagens ainda');
    expect(rows[1]!).toHaveAttribute('href', '/sessions/s2');
    expect(rows[1]!).toHaveTextContent('Side task');
    expect(rows[1]!).toHaveTextContent('Agente da sessão');
    expect(rows[1]!).toHaveTextContent('hi');
  });

  it('a session shows how many subagents are running and what it cost', () => {
    renderHome([
      ...shopStarted,
      {
        type: 'agent.spawned',
        payload: {
          sessionId: 's1',
          agentId: 'ag1',
          toolUseId: null,
          parentAgentId: null,
          name: null,
          description: 'review',
          agentType: null,
          taskType: null,
          requestedModel: null,
          requestedEffort: null,
          background: false,
        },
      },
      {
        type: 'turn.finished',
        payload: {
          sessionId: 's1',
          outcome: 'success',
          isError: false,
          result: '',
          costUsd: 0.5,
          durationMs: 1,
          turns: 1,
          inputTokens: 1,
          outputTokens: 1,
        },
      },
    ]);
    const row = within(section('Sessões')).getByRole('link');
    expect(row).toHaveTextContent('1 subagente rodando');
    expect(row).toHaveTextContent('Custo: US$ 0,50');
  });
});
