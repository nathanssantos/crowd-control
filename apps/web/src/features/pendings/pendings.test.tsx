import { emptyWorkspace, waitingSignature } from '@crowd-control/core';
import type { DomainEvent, LoopLedger, Pending } from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { agentSpawned, toolStarted, transcriptOf } from '../../testing/events.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { attentionItem, envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { AttentionInbox } from '../attention/AttentionInbox.tsx';
import { HomePage } from '../home/HomePage.tsx';
import { SessionPanel } from '../session/SessionPanel.tsx';
import { SettingsForm } from '../settings/SettingsForm.tsx';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { pendingChip, pendingReference, pendingRequest } from './pendingWords.ts';

function pending(kind: Pending['kind'], overrides: Partial<Pending> = {}): Pending {
  return {
    id: `${kind}-1`,
    projectId: 'p1',
    source: 'code',
    kind,
    reference: '#12',
    title: 'feat: supplier form',
    url: 'https://example.test/shop/pull/12',
    count: null,
    detail: null,
    stale: false,
    ...overrides,
  };
}

function found(pendings: Pending[], projectId = 'p1'): DomainEvent {
  return { type: 'pendings.changed', payload: { projectId, pendings } };
}

const FROM_SOURCES: Pending[] = [
  pending('open_threads', { count: 2 }),
  pending('review_requested', {
    id: 'review-9',
    reference: '#9',
    title: 'fix: tax rounding',
    url: 'https://example.test/shop/pull/9',
  }),
  pending('card_to_move', {
    id: 'card-2',
    source: 'tasks',
    reference: 'SHOP-2',
    title: 'Supplier API',
    url: 'https://example.test/t/SHOP-2',
    detail: 'The review was merged and the card is still in review.',
  }),
  pending('loop_paused', {
    id: 'loop-9',
    source: 'loops',
    reference: 'epic-9',
    title: 'epic-9 — Supplier form',
    url: null,
    count: 1,
    detail: 'Which centre?',
  }),
];

const LOOP_WAITING: LoopLedger = {
  schemaVersion: 1,
  scope: 'epic-9',
  title: 'epic-9 — Supplier form',
  status: 'PAUSED',
  mode: 'performance',
  lastTick: FIXTURE_TIME,
  reportUrl: null,
  limits: { devTotal: null, devPerLane: null, reviewers: null },
  startedAt: FIXTURE_TIME,
  endedAt: null,
  items: [
    { number: '1', title: 'Survey', state: 'done', lane: 'docs', deps: [], badDeps: [] },
    { number: '2', title: 'API', state: 'open', lane: 'back', deps: ['1'], badDeps: [] },
  ],
  ready: [],
  stuck: {},
  unreadableLines: 0,
  questions: [],
};
const LOOP_DONE: LoopLedger = { ...LOOP_WAITING, status: 'DONE' };

describe('words of a source item', () => {
  it.each([
    ['review_requested', null, 'Revisão pedida a você'],
    ['open_threads', 1, '1 thread aberta'],
    ['open_threads', 3, '3 threads abertas'],
    ['changes_requested', null, 'Mudança pedida'],
    ['pipeline_failed', null, 'Pipeline falhou'],
    ['conflicts', null, 'Conflito com a base'],
    ['ready_to_merge', null, 'Aprovada e verde: pode mesclar'],
    ['card_rejected', null, 'Card rejeitado'],
    ['card_to_move', null, 'Card atrás do código'],
    ['loop_paused', 2, 'Loop pausado'],
    ['source_failed', null, 'Fonte fora do ar'],
  ] as const)('%s with count %s reads "%s"', (kind, count, chip) => {
    expect(pendingChip({ kind, count })).toBe(chip);
  });

  it.each([
    ['review_requested', 'Revisa a #12: https://example.test/shop/pull/12'],
    ['open_threads', 'Responde as threads abertas da #12: https://example.test/shop/pull/12'],
    ['changes_requested', 'Faz as mudanças pedidas na #12: https://example.test/shop/pull/12'],
    ['pipeline_failed', 'Conserta a pipeline da #12: https://example.test/shop/pull/12'],
    ['conflicts', 'Resolve o conflito da #12: https://example.test/shop/pull/12'],
    ['ready_to_merge', 'Mescla a #12: https://example.test/shop/pull/12'],
    ['card_rejected', 'Retoma o card #12 — feat: supplier form: https://example.test/shop/pull/12'],
    ['card_to_move', 'Move o card #12 — feat: supplier form para a coluna certa.'],
    ['loop_paused', '/workflow-loop resume o loop #12'],
  ] as const)('%s writes its own request', (kind, request) => {
    expect(pendingRequest(pending(kind))).toBe(request);
  });

  it('a source out of reach writes no request and is named by what it reads', () => {
    expect(pendingRequest(pending('source_failed'))).toBeNull();
    expect(pendingReference(pending('source_failed', { source: 'code', reference: 'code' }))).toBe(
      'revisões',
    );
    expect(pendingReference(pending('source_failed', { source: 'tasks' }))).toBe('tarefas');
    expect(pendingReference(pending('source_failed', { source: 'loops' }))).toBe('loops');
    expect(pendingReference(pending('review_requested'))).toBe('#12');
  });
});

function renderHome(events: DomainEvent[], overrides: Partial<ApiClient> = {}) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes([...shopStarted, ...events])) store.getState().applyEvent(event);
  const actions = shellActionsOfTheTest();
  renderWithPanel(
    <ShellActionsContext value={actions}>
      <HomePage />
    </ShellActionsContext>,
    {
      store,
      client: fakeClient({
        work: () => Promise.resolve({ available: false, snapshot: null }),
        ...overrides,
      }),
    },
  );
  return { actions, store, user: userEvent.setup() };
}

function waitingRegion(): HTMLElement {
  return screen.getByRole('region', { name: 'Precisa de você' });
}

function itemOf(reference: string): HTMLElement {
  const item = within(waitingRegion())
    .getAllByRole('listitem')
    .find((candidate) => within(candidate).queryByText(reference, { exact: true }));
  if (!item) throw new Error(`no item for ${reference}`);
  return item;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('one list of what waits for the person', () => {
  it('what the agents ask comes first, then what the sources ask, under the project', () => {
    renderHome([
      found(FROM_SOURCES),
      { type: 'attention.raised', payload: { item: attentionItem() } },
    ]);
    const region = waitingRegion();
    expect(within(region).getByRole('article', { name: 'Leave draft' })).toBeVisible();
    expect(within(region).getByRole('heading', { level: 3, name: 'Shop' })).toBeVisible();
    expect(region).toHaveTextContent(/Leave draft.*Shop.*#12.*#9.*SHOP-2.*epic-9/);
  });

  it('a source item says its kind, reference, title and detail', () => {
    renderHome([found(FROM_SOURCES)]);
    expect(itemOf('#12')).toHaveTextContent('2 threads abertas');
    expect(itemOf('#12')).toHaveTextContent('feat: supplier form');
    expect(itemOf('#9')).toHaveTextContent('Revisão pedida a você');
    expect(itemOf('SHOP-2')).toHaveTextContent('Card atrás do código');
    expect(itemOf('SHOP-2')).toHaveTextContent(
      'The review was merged and the card is still in review.',
    );
    expect(itemOf('epic-9')).toHaveTextContent('Loop pausado');
    expect(itemOf('epic-9')).toHaveTextContent('Which centre?');
  });

  it('a source item opens at its source outside the panel, and a loop opens inside it', () => {
    renderHome([found(FROM_SOURCES)]);
    const outside = within(itemOf('#12')).getByRole('link', { name: 'Abrir na origem' });
    expect(outside).toHaveAttribute('href', 'https://example.test/shop/pull/12');
    expect(outside).toHaveAttribute('target', '_blank');
    expect(outside).toHaveAttribute('rel', 'noopener noreferrer');
    const loop = itemOf('epic-9');
    expect(within(loop).getByRole('link', { name: 'Abrir o loop' })).toHaveAttribute(
      'href',
      '/projects/p1/loops/epic-9',
    );
    expect(within(loop).queryByRole('link', { name: 'Abrir na origem' })).toBeNull();
  });

  it('an address that is not a web address never becomes a link', () => {
    renderHome([found([pending('review_requested', { url: 'javascript:alert(1)' })])]);
    expect(within(itemOf('#12')).queryByRole('link')).toBeNull();
  });

  it('"Pedir a um agente" opens a request for that project with the item written, and sends nothing', async () => {
    const createRequest = vi.fn<ApiClient['createRequest']>();
    const { actions, user } = renderHome([found(FROM_SOURCES)], { createRequest });
    const ask = screen.getByRole('button', { name: 'Pedir a um agente: #12' });
    expect(ask).toHaveTextContent(/^Pedir a um agente$/);
    await user.click(ask);
    expect(actions.openRequestDialog).toHaveBeenCalledWith({
      projectId: 'p1',
      text: 'Responde as threads abertas da #12: https://example.test/shop/pull/12',
    });
    await user.click(screen.getByRole('button', { name: 'Pedir a um agente: epic-9' }));
    expect(actions.openRequestDialog).toHaveBeenLastCalledWith({
      projectId: 'p1',
      text: '/workflow-loop resume o loop epic-9',
    });
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('a source out of reach shows its error, offers no request and can be checked again', async () => {
    const checkPendings = vi.fn<ApiClient['checkPendings']>().mockResolvedValue([]);
    const { user } = renderHome(
      [
        found([
          pending('source_failed', {
            source: 'tasks',
            reference: 'tasks',
            title: 'The board refused the token.',
            url: null,
          }),
        ]),
      ],
      { checkPendings },
    );
    const item = itemOf('tarefas');
    expect(item).toHaveTextContent('Fonte fora do ar');
    expect(item).toHaveTextContent('The board refused the token.');
    expect(within(item).queryByRole('button', { name: /^Pedir a um agente/ })).toBeNull();
    await user.click(within(item).getByRole('button', { name: 'Conferir de novo' }));
    expect(checkPendings).toHaveBeenCalledWith('p1');
  });

  it('an item of the last reading stays, marked as such', () => {
    renderHome([found([pending('review_requested', { stale: true })])]);
    expect(itemOf('#12')).toHaveTextContent('da última leitura');
  });

  it('a session that stopped with an error and an account nobody is in ask for the person too', async () => {
    const { actions, user } = renderHome([
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'failed' } },
      {
        type: 'account.saved',
        payload: {
          account: {
            id: 'acc-2',
            label: 'Pessoal',
            configDirectory: '/home/dev/accounts/acc-2',
            enabled: true,
            allowedProjectIds: null,
            identity: null,
          },
        },
      },
    ]);
    const region = waitingRegion();
    const failed = within(region).getByText('Sessão parou com erro').closest('li');
    expect(failed).toHaveTextContent('Shop');
    expect(within(region).getByRole('link', { name: 'Abrir a sessão' })).toHaveAttribute(
      'href',
      '/sessions/s1',
    );
    expect(within(region).getByText('Conta sem login')).toBeVisible();
    await user.click(within(region).getByRole('button', { name: 'Entrar na conta Pessoal' }));
    expect(actions.openAccounts).toHaveBeenCalledWith('acc-2');
  });
});

describe('what the person marks as handled', () => {
  const REVIEW_KEY = 'p1:review-9';

  function renderDismissing(events: DomainEvent[] = [found(FROM_SOURCES)]) {
    const dismissWaiting = vi.fn<ApiClient['dismissWaiting']>().mockResolvedValue(undefined);
    const restoreWaiting = vi.fn<ApiClient['restoreWaiting']>().mockResolvedValue(undefined);
    const rendered = renderHome(events, { dismissWaiting, restoreWaiting });
    const markedAsHandled = (key: string) => {
      const signature = waitingSignature(rendered.store.getState().workspace, key) ?? '';
      const [event] = envelopes([{ type: 'waiting.dismissed', payload: { key, signature } }], 100);
      if (!event) throw new Error('fixture without the event');
      act(() => {
        rendered.store.getState().applyEvent(event);
      });
    };
    return { ...rendered, dismissWaiting, restoreWaiting, markedAsHandled };
  }

  it('every source row offers to give it as handled, named by its reference, with what happens next', async () => {
    const { dismissWaiting, user } = renderDismissing();
    for (const reference of ['#12', '#9', 'SHOP-2', 'epic-9']) {
      expect(
        within(itemOf(reference)).getByRole('button', {
          name: `Dar como resolvida: ${reference}`,
        }),
      ).toHaveTextContent(/^Dar como resolvida$/);
    }
    const resolve = within(itemOf('#9')).getByRole('button', { name: 'Dar como resolvida: #9' });
    await user.hover(resolve);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Sai da lista. Volta sozinha se mudar.',
    );
    await user.click(resolve);
    expect(dismissWaiting).toHaveBeenCalledWith(REVIEW_KEY);
  });

  it('a row given as handled leaves the list and waits at the foot of its group, to be brought back', async () => {
    const { markedAsHandled, restoreWaiting, user } = renderDismissing();
    markedAsHandled(REVIEW_KEY);
    const region = waitingRegion();
    expect(within(region).queryByRole('button', { name: 'Pedir a um agente: #9' })).toBeNull();
    await user.click(within(region).getByRole('button', { name: '1 resolvida' }));
    await user.click(within(region).getByRole('button', { name: 'Trazer de volta: #9' }));
    expect(restoreWaiting).toHaveBeenCalledWith(REVIEW_KEY);
  });

  it('after it leaves, the focus stays in its group', async () => {
    const { markedAsHandled, user } = renderDismissing();
    await user.click(screen.getByRole('button', { name: 'Dar como resolvida: #9' }));
    markedAsHandled(REVIEW_KEY);
    await waitFor(() => {
      expect(
        within(waitingRegion()).getByRole('heading', { level: 3, name: 'Shop' }),
      ).toHaveFocus();
    });
  });

  it('with everything handled the section still offers to bring each one back', async () => {
    const only = [pending('review_requested', { id: 'review-9', reference: '#9' })];
    const { markedAsHandled, user } = renderDismissing([found(only)]);
    markedAsHandled(REVIEW_KEY);
    const region = waitingRegion();
    expect(within(region).getByText('Nada espera você agora')).toBeVisible();
    await user.click(within(region).getByRole('button', { name: '1 resolvida' }));
    expect(within(region).getByRole('button', { name: 'Trazer de volta: #9' })).toBeVisible();
  });

  it('a mark the service refused says so in the row', async () => {
    const { user } = renderHome([found(FROM_SOURCES)], {
      dismissWaiting: () => Promise.reject(new ApiError(404, 'not_found', 'Gone.')),
    });
    await user.click(screen.getByRole('button', { name: 'Dar como resolvida: #9' }));
    expect(await within(itemOf('#9')).findByRole('alert')).toHaveTextContent(
      'Não deu para dar como resolvida.',
    );
  });

  it('what the panel itself asks can be given as handled too, and brought back', async () => {
    const { dismissWaiting, markedAsHandled, user } = renderDismissing([
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'failed' } },
    ]);
    await user.click(screen.getByRole('button', { name: 'Dar como resolvida: Shop' }));
    expect(dismissWaiting).toHaveBeenCalledWith('session_failed:s1');
    markedAsHandled('session_failed:s1');
    expect(screen.queryByText('Sessão parou com erro')).toBeNull();
    await user.click(screen.getByRole('button', { name: '1 resolvida' }));
    expect(screen.getByRole('button', { name: 'Trazer de volta: Shop' })).toBeVisible();
  });

  it('the loop row names the loop without repeating its key, and concludes it after asking', async () => {
    const setLoopStatus = vi.fn<ApiClient['setLoopStatus']>().mockResolvedValue(LOOP_DONE);
    const { user } = renderHome([found(FROM_SOURCES)], {
      loop: () => Promise.resolve(LOOP_WAITING),
      setLoopStatus,
    });
    const row = itemOf('epic-9');
    expect(row).toHaveTextContent('Supplier form');
    expect(row).not.toHaveTextContent('epic-9 — Supplier form');
    await user.click(within(row).getByRole('button', { name: 'Concluir o loop: epic-9' }));
    const dialog = await screen.findByRole('dialog', { name: 'Concluir o loop' });
    expect(
      await within(dialog).findByText('Este loop ainda tem 1 item aberto. Ele fica como está.'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    expect(setLoopStatus).toHaveBeenCalledWith('p1', 'epic-9', 'done');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('the loop cannot be concluded before its items are read', async () => {
    const { user } = renderHome([found(FROM_SOURCES)], {
      loop: () => new Promise(() => undefined),
    });
    await user.click(screen.getByRole('button', { name: 'Concluir o loop: epic-9' }));
    const dialog = await screen.findByRole('dialog', { name: 'Concluir o loop' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Lendo os itens do loop…');
    expect(within(dialog).getByRole('button', { name: 'Concluir' })).toBeDisabled();
  });

  it('in the header the action is one icon, named by the reference', async () => {
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    for (const event of envelopes([...shopStarted, found(FROM_SOURCES)])) {
      store.getState().applyEvent(event);
    }
    renderWithPanel(
      <ShellActionsContext value={shellActionsOfTheTest()}>
        <AttentionInbox />
      </ShellActionsContext>,
      { store },
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '4 pendências esperam você' }));
    const inbox = screen.getByRole('dialog', { name: 'Precisa de você' });
    expect(within(inbox).getByRole('button', { name: 'Dar como resolvida: #9' })).toHaveTextContent(
      /^$/,
    );
  });
});

describe('checking the sources now', () => {
  it('reads every project, says it is busy with the time, and keeps the list on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const checkPendings = vi
      .fn<ApiClient['checkPendings']>()
      .mockReturnValue(new Promise<Pending[]>(() => undefined));
    const { user } = renderHome(
      [
        found(FROM_SOURCES),
        {
          type: 'project.registered',
          payload: {
            project: { id: 'p2', name: 'Warehouse', path: '/repos/wh', createdAt: FIXTURE_TIME },
          },
        },
      ],
      { checkPendings },
    );
    await user.click(screen.getByRole('button', { name: 'Conferir as fontes agora' }));
    expect(checkPendings.mock.calls.map(([projectId]) => projectId).sort()).toEqual(['p1', 'p2']);
    const busy = within(waitingRegion()).getByRole('status');
    expect(busy).toHaveTextContent('Conferindo as fontes…');
    await act(() => vi.advanceTimersByTimeAsync(1000 * 80));
    expect(busy).toHaveTextContent(/1 min 20 s/);
    expect(screen.getByRole('button', { name: 'Conferir as fontes agora' })).toBeDisabled();
    expect(itemOf('#12')).toBeVisible();
  });

  it('two clicks before the screen redraws read once', async () => {
    const checkPendings = vi
      .fn<ApiClient['checkPendings']>()
      .mockReturnValue(new Promise<Pending[]>(() => undefined));
    renderHome([], { checkPendings });
    const check = screen.getByRole('button', { name: 'Conferir as fontes agora' });
    check.click();
    check.click();
    await waitFor(() => {
      expect(checkPendings).toHaveBeenCalledTimes(1);
    });
    await screen.findByRole('status');
    expect(checkPendings).toHaveBeenCalledTimes(1);
  });

  it('with nothing pending the section is one quiet line, and the button is still there', () => {
    renderHome([]);
    const region = waitingRegion();
    expect(within(region).getByText('Nada espera você agora')).toBeVisible();
    expect(within(region).getByRole('button', { name: 'Conferir as fontes agora' })).toBeEnabled();
    expect(within(region).queryByRole('listitem')).toBeNull();
  });

  it('a reading that fails says what the service said', async () => {
    const checkPendings = vi
      .fn<ApiClient['checkPendings']>()
      .mockRejectedValue(new ApiError(502, 'skill_failed', 'The queue skill crashed.'));
    const { user } = renderHome([], { checkPendings });
    await user.click(screen.getByRole('button', { name: 'Conferir as fontes agora' }));
    expect(await screen.findByText('The queue skill crashed.')).toBeVisible();
  });
});

describe('the count of what waits', () => {
  function renderInbox(events: DomainEvent[]) {
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    for (const event of envelopes([...shopStarted, ...events])) store.getState().applyEvent(event);
    renderWithPanel(
      <ShellActionsContext value={shellActionsOfTheTest()}>
        <AttentionInbox />
      </ShellActionsContext>,
      { store },
    );
    return userEvent.setup();
  }

  it('the header counts what the agents and the sources ask, together', () => {
    renderInbox([
      found(FROM_SOURCES),
      { type: 'attention.raised', payload: { item: attentionItem() } },
    ]);
    expect(screen.getByRole('button', { name: '5 pendências esperam você' })).toBeVisible();
  });

  it('with only source items the header still counts them, and its list shows them', async () => {
    const user = renderInbox([found(FROM_SOURCES)]);
    await user.click(screen.getByRole('button', { name: '4 pendências esperam você' }));
    const inbox = screen.getByRole('dialog', { name: 'Precisa de você' });
    expect(within(inbox).getAllByRole('listitem')).toHaveLength(4);
    expect(within(inbox).getByRole('button', { name: 'Pedir a um agente: #9' })).toBeVisible();
  });

  it('one source item is counted in the singular', () => {
    renderInbox([found([pending('review_requested')])]);
    expect(screen.getByRole('button', { name: '1 pendência espera você' })).toBeVisible();
  });
});

describe('watching the sources by itself', () => {
  function renderSettings(events: DomainEvent[] = []) {
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    for (const event of envelopes(events)) store.getState().applyEvent(event);
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockResolvedValue(store.getState().workspace.settings);
    renderWithPanel(<SettingsForm />, { store, client: fakeClient({ updateSettings }) });
    return { updateSettings, user: userEvent.setup() };
  }

  it('reads every 10 minutes unless told otherwise, and says that it only reads', async () => {
    const { updateSettings, user } = renderSettings();
    const interval = screen.getByRole('combobox', { name: 'Conferir as fontes sozinho' });
    expect(interval).toHaveTextContent('a cada 10 min');
    expect(
      screen.getByText('O painel lê suas revisões, cards e loops de tempo em tempo. Ele só lê.'),
    ).toBeVisible();
    await user.click(interval);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'a cada 5 min',
      'a cada 10 min',
      'a cada 30 min',
      'a cada hora',
      'nunca',
    ]);
    await user.click(screen.getByRole('option', { name: 'nunca' }));
    expect(updateSettings).toHaveBeenCalledWith({ sourceWatchMinutes: 0 });
  });
});

describe('what a session left running in the background', () => {
  function backgroundStarted(taskId: string, description: string): DomainEvent {
    return {
      type: 'background.started',
      payload: { sessionId: 's1', taskId, toolUseId: null, description, taskType: 'local_bash' },
    };
  }

  it('shows in the agents of the side panel, as a group of its own, with state and summary', () => {
    renderWithPanel(
      <SessionPanel
        transcript={transcriptOf([
          toolStarted('t-agent', 'Agent', { description: 'Check the review' }),
          agentSpawned('ag1', 't-agent'),
          backgroundStarted('bg1', 'Watch the pipeline'),
          backgroundStarted('bg2', 'Watch the reviews'),
          {
            type: 'background.finished',
            payload: {
              sessionId: 's1',
              taskId: 'bg2',
              status: 'completed',
              summary: 'Two approved.',
            },
          },
        ])}
        tab="agents"
        onTabChange={() => undefined}
      />,
    );
    const group = screen.getByRole('region', { name: 'Em segundo plano' });
    const [running, done] = within(group).getAllByRole('listitem');
    expect(running).toHaveTextContent('Watch the pipeline');
    expect(running).toHaveTextContent('Rodando');
    expect(done).toHaveTextContent('Watch the reviews');
    expect(done).toHaveTextContent('Concluído');
    expect(done).toHaveTextContent('Two approved.');
    expect(screen.getByText('work of ag1')).toBeVisible();
  });

  it('a session with only background work does not look empty', () => {
    renderWithPanel(
      <SessionPanel
        transcript={transcriptOf([backgroundStarted('bg1', 'Watch the pipeline')])}
        tab="agents"
        onTabChange={() => undefined}
      />,
    );
    expect(screen.getByRole('region', { name: 'Em segundo plano' })).toBeVisible();
    expect(screen.queryByText('Nenhum subagente ainda')).toBeNull();
  });

  it('the home page says how many a session has running', () => {
    renderHome([backgroundStarted('bg1', 'Watch the pipeline')]);
    expect(screen.getByRole('region', { name: 'Sessões' })).toHaveTextContent('1 em segundo plano');
  });
});

describe('agents of a session, in the side panel', () => {
  function agentFinished(agentId: string, summary: string): DomainEvent {
    return {
      type: 'agent.finished',
      payload: {
        sessionId: 's1',
        agentId,
        status: 'completed',
        summary,
      },
    };
  }

  function handedBack(toolUseId: string, agentToolUseId: string, message: string): DomainEvent {
    return {
      type: 'tool.started',
      payload: {
        sessionId: 's1',
        toolUseId,
        agentToolUseId,
        name: 'SubagentHandback',
        input: { message },
      },
    };
  }

  function renderAgents(events: DomainEvent[]) {
    renderWithPanel(
      <SessionPanel transcript={transcriptOf(events)} tab="agents" onTabChange={() => undefined} />,
    );
    return userEvent.setup();
  }

  const TWO_AGENTS: DomainEvent[] = [
    toolStarted('t-first', 'Agent', { description: 'Review by correctness' }),
    agentSpawned('first', 't-first'),
    toolStarted('t-second', 'Agent', { description: 'Review by lessons' }),
    agentSpawned('second', 't-second'),
    handedBack('h1', 't-first', 'Verdict: failed.\n\nFix both and run the tests again.'),
    agentFinished('first', "This agent's report was delivered to you as a message."),
  ];

  it('who still runs comes first, whatever the order they started in', () => {
    renderAgents(TWO_AGENTS);
    const [running, ended] = within(screen.getByRole('tabpanel')).getAllByRole('listitem');
    expect(running).toHaveTextContent('work of second');
    expect(running).toHaveTextContent('Rodando');
    expect(ended).toHaveTextContent('work of first');
    expect(ended).toHaveTextContent('Concluído');
  });

  it('an agent that handed a report back shows it, never the pointer of the engine', () => {
    renderAgents(TWO_AGENTS);
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('Verdict: failed.');
    expect(panel).not.toHaveTextContent('report was delivered to you');
    expect(panel).not.toHaveTextContent('SubagentHandback');
  });

  it('the whole report opens in a dialog named by the agent, and closing gives the focus back', async () => {
    const user = renderAgents(TWO_AGENTS);
    const open = screen.getByRole('button', { name: 'Ver o relatório' });
    await user.click(open);
    const report = await screen.findByRole('dialog', { name: /code-review 1/ });
    expect(await within(report).findByText('Fix both and run the tests again.')).toBeVisible();
    await user.click(within(report).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(open).toHaveFocus();
    });
  });

  it('an agent without a report offers none', () => {
    renderAgents(TWO_AGENTS.slice(0, 4));
    expect(screen.queryByRole('button', { name: 'Ver o relatório' })).toBeNull();
  });
});
