import type { Review, WorkItem, WorkResponse, WorkSnapshot } from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { WorkPage } from './WorkPage.tsx';
import { WorkSummary } from './WorkSummary.tsx';
import { boardColumns, inBoardOrder } from './workViews.ts';

function card(key: string, overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    key,
    title: `Title of ${key}`,
    status: 'development',
    url: `https://example.test/t/${key}`,
    parentKey: null,
    hasDescription: true,
    updatedOn: '2026-11-24',
    queue: 'in_flight',
    pendingSubtasks: 0,
    ...overrides,
  };
}

function review(number: number, overrides: Partial<Review> = {}): Review {
  return {
    repository: 'shop',
    number,
    title: `review ${String(number)}`,
    branch: `feat/branch-${String(number)}`,
    url: `https://example.test/r/${String(number)}`,
    draft: false,
    pipeline: 'success',
    role: 'mine',
    ...overrides,
  };
}

function snapshot(overrides: Partial<WorkSnapshot> = {}): WorkSnapshot {
  return {
    collectedAt: FIXTURE_TIME,
    board: { name: 'Shop board', columns: ['backlog', 'ready to start', 'development'] },
    items: [
      card('SHOP-2'),
      card('SHOP-3', {
        status: 'ready to start',
        queue: 'todo',
        parentKey: 'SHOP-1',
        pendingSubtasks: 2,
        hasDescription: false,
      }),
      card('SHOP-9', { status: 'waiting for design', url: null }),
    ],
    reviews: [
      review(12, { title: 'feat: supplier form', draft: true }),
      review(9, { title: 'fix: tax rounding', role: 'reviewer', pipeline: 'running' }),
    ],
    sources: { tasks: { state: 'ok' }, code: { state: 'ok' } },
    ...overrides,
  };
}

function collected(overrides: Partial<WorkSnapshot> = {}): WorkResponse {
  return { available: true, snapshot: snapshot(overrides) };
}

function shopStore() {
  const store = createPanelStore();
  for (const event of envelopes(shopStarted)) store.getState().applyEvent(event);
  return store;
}

function renderWork(overrides: Partial<ApiClient>) {
  const actions = shellActionsOfTheTest();
  renderWithPanel(
    <ShellActionsContext value={actions}>
      <WorkPage />
    </ShellActionsContext>,
    {
      client: fakeClient({
        boardRules: () => Promise.resolve({ available: false, rules: null }),
        workActions: () => Promise.resolve({ declared: false, actions: [], problems: [] }),
        deliveries: () => Promise.resolve({ available: false, snapshot: null }),
        ...overrides,
      }),
      store: shopStore(),
      path: '/work',
    },
  );
  return { actions, user: userEvent.setup() };
}

afterEach(() => {
  restoreViewport();
  window.localStorage.clear();
});

describe('cards on a board', () => {
  it('one column per column of the board, in its order, and the rest under "Outros"', () => {
    const columns = boardColumns(snapshot());
    expect(columns.map((column) => [column.name, column.items.map((item) => item.key)])).toEqual([
      ['backlog', []],
      ['ready to start', ['SHOP-3']],
      ['development', ['SHOP-2']],
      ['Outros', ['SHOP-9']],
    ]);
  });

  it('with every card on a known column there is no "Outros"', () => {
    const columns = boardColumns(snapshot({ items: [card('SHOP-2')] }));
    expect(columns.map((column) => column.name)).toEqual([
      'backlog',
      'ready to start',
      'development',
    ]);
  });

  it('the list follows the order of the board', () => {
    expect(inBoardOrder(snapshot()).map((item) => item.key)).toEqual([
      'SHOP-3',
      'SHOP-2',
      'SHOP-9',
    ]);
  });
});

describe('tasks page', () => {
  it('has one section per project, named by it', async () => {
    renderWork({ work: () => Promise.resolve(collected()) });
    expect(screen.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Shop' })).toBeInTheDocument();
  });

  it('a project without the queue skill says so in one line and offers no collection', async () => {
    renderWork({ work: () => Promise.resolve({ available: false, snapshot: null }) });
    expect(
      await screen.findByText('Este projeto não tem a skill de fila configurada.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Atualizar tarefas de Shop' })).toBeNull();
  });

  it('before the first collection it says so and offers to collect', async () => {
    renderWork({ work: () => Promise.resolve({ available: true, snapshot: null }) });
    expect(await screen.findByText('Ainda não coletei as tarefas deste projeto.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Atualizar tarefas de Shop' })).toBeEnabled();
  });

  it('opening the page reads the last collection and does not collect', async () => {
    const refreshWork = vi.fn<ApiClient['refreshWork']>();
    renderWork({ work: () => Promise.resolve(collected()), refreshWork });
    expect(await screen.findByText(/^coletado /)).toBeVisible();
    expect(refreshWork).not.toHaveBeenCalled();
  });

  it('collecting shows that it is busy and then the new cards', async () => {
    let finish: (response: WorkResponse) => void = () => undefined;
    const refreshWork = vi.fn<ApiClient['refreshWork']>().mockReturnValue(
      new Promise<WorkResponse>((resolve) => {
        finish = resolve;
      }),
    );
    const { user } = renderWork({
      work: () => Promise.resolve({ available: true, snapshot: null }),
      refreshWork,
    });
    const collect = await screen.findByRole('button', { name: 'Atualizar tarefas de Shop' });
    await user.click(collect);
    expect(await screen.findByText(/^Coletando… costuma levar cerca de um minuto\./)).toBeVisible();
    expect(collect).toBeDisabled();
    finish(collected());
    expect(await screen.findByText('Title of SHOP-2')).toBeVisible();
    expect(screen.queryByText(/^Coletando…/)).toBeNull();
    expect(refreshWork).toHaveBeenCalledWith('p1');
  });

  it('a collection reads the rules of the board and the actions of the project again', async () => {
    const boardRules = vi
      .fn<ApiClient['boardRules']>()
      .mockResolvedValue({ available: false, rules: null });
    const workActions = vi
      .fn<ApiClient['workActions']>()
      .mockResolvedValue({ declared: false, actions: [], problems: [] });
    const { user } = renderWork({
      work: () => Promise.resolve(collected()),
      refreshWork: () => Promise.resolve(collected()),
      boardRules,
      workActions,
    });
    await screen.findByText('Title of SHOP-2');
    await waitFor(() => {
      expect(boardRules).toHaveBeenCalledTimes(1);
    });
    await user.click(screen.getByRole('button', { name: 'Atualizar tarefas de Shop' }));
    await waitFor(() => {
      expect(boardRules).toHaveBeenCalledTimes(2);
    });
    expect(workActions).toHaveBeenCalledTimes(2);
  });

  it('a long collection keeps the last cards on screen and counts the seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const refreshWork = vi
      .fn<ApiClient['refreshWork']>()
      .mockReturnValue(new Promise<WorkResponse>(() => undefined));
    const { user } = renderWork({ work: () => Promise.resolve(collected()), refreshWork });
    await user.click(await screen.findByRole('button', { name: 'Atualizar tarefas de Shop' }));
    const busy = await screen.findByText(/^Coletando…/);
    expect(busy).toHaveTextContent('Coletando… costuma levar cerca de um minuto.');
    await act(() => vi.advanceTimersByTimeAsync(1000 * 68));
    expect(busy).toHaveTextContent(/1 ?min 0?8 ?s|68 ?s/);
    expect(screen.getByText('Title of SHOP-2')).toBeVisible();
    vi.useRealTimers();
  });

  it('two clicks before the screen redraws collect once', async () => {
    const refreshWork = vi
      .fn<ApiClient['refreshWork']>()
      .mockReturnValue(new Promise<WorkResponse>(() => undefined));
    renderWork({
      work: () => Promise.resolve({ available: true, snapshot: null }),
      refreshWork,
    });
    const collect = await screen.findByRole('button', { name: 'Atualizar tarefas de Shop' });
    collect.click();
    collect.click();
    await waitFor(() => {
      expect(refreshWork).toHaveBeenCalledTimes(1);
    });
    await screen.findByText(/^Coletando… costuma levar cerca de um minuto\./);
    expect(refreshWork).toHaveBeenCalledTimes(1);
  });

  it('a collection that fails says what the service said and keeps the last cards', async () => {
    const refreshWork = vi
      .fn<ApiClient['refreshWork']>()
      .mockRejectedValue(new ApiError(502, 'skill_failed', 'The queue skill timed out.'));
    const { user } = renderWork({ work: () => Promise.resolve(collected()), refreshWork });
    await user.click(await screen.findByRole('button', { name: 'Atualizar tarefas de Shop' }));
    expect(await screen.findByText('The queue skill timed out.')).toBeVisible();
    expect(screen.getByText('Title of SHOP-2')).toBeVisible();
  });

  it('a page that cannot read the last collection offers to try again', async () => {
    const work = vi
      .fn<ApiClient['work']>()
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'The data folder is locked.'))
      .mockResolvedValue(collected());
    const { user } = renderWork({ work });
    expect(await screen.findByText('The data folder is locked.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Title of SHOP-2')).toBeVisible();
  });

  it('a source that failed says why, and the other source still shows', async () => {
    renderWork({
      work: () =>
        Promise.resolve(
          collected({
            sources: {
              tasks: { state: 'error', message: 'The board refused the token.' },
              code: { state: 'ok' },
            },
          }),
        ),
    });
    expect(await screen.findByText('The board refused the token.')).toBeVisible();
    expect(screen.queryByText('Title of SHOP-2')).toBeNull();
    const reviews = screen.getByRole('region', { name: 'Revisões abertas de Shop' });
    expect(within(reviews).getByText('feat: supplier form')).toBeVisible();
  });

  it('a source that is not configured says so', async () => {
    renderWork({
      work: () =>
        Promise.resolve(
          collected({
            reviews: [],
            sources: { tasks: { state: 'ok' }, code: { state: 'not_configured' } },
          }),
        ),
    });
    const reviews = await screen.findByRole('region', { name: 'Revisões abertas de Shop' });
    expect(within(reviews).getByText(/Fonte não configurada/)).toBeVisible();
    expect(screen.getByText('Title of SHOP-2')).toBeVisible();
  });
});

describe('cards as a board', () => {
  it('on a wide screen the cards open as a board, one named list per column, with its count', async () => {
    renderWork({ work: () => Promise.resolve(collected()) });
    const ready = await screen.findByRole('list', { name: 'ready to start' });
    expect(screen.getByRole('radio', { name: 'Quadro' })).toBeChecked();
    expect(within(ready).getAllByRole('listitem')).toHaveLength(1);
    expect(
      within(screen.getByRole('list', { name: 'backlog' })).queryAllByRole('listitem'),
    ).toEqual([]);
    expect(
      within(screen.getByRole('list', { name: 'Outros' })).getByText('Title of SHOP-9'),
    ).toBeVisible();
    expect(
      ['backlog', 'ready to start', 'development', 'Outros'].map(
        (column) => screen.getByRole('list', { name: column }).parentElement?.textContent ?? '',
      ),
    ).toEqual([
      expect.stringMatching(/^backlog0/),
      expect.stringMatching(/^ready to start1/),
      expect.stringMatching(/^development1/),
      expect.stringMatching(/^Outros1/),
    ]);
  });

  it('a card says its key, title, parent, pending subtasks, missing description and queue', async () => {
    renderWork({ work: () => Promise.resolve(collected()) });
    const item = within(await screen.findByRole('list', { name: 'ready to start' })).getByRole(
      'listitem',
    );
    expect(item).toHaveTextContent('SHOP-3');
    expect(item).toHaveTextContent('Title of SHOP-3');
    expect(item).toHaveTextContent('parte de SHOP-1');
    expect(item).toHaveTextContent('2 subtarefas pendentes');
    expect(item).toHaveTextContent('sem descrição');
    expect(item).toHaveTextContent('na fila');
    const plain = within(screen.getByRole('list', { name: 'development' })).getByRole('listitem');
    expect(plain).not.toHaveTextContent(/parte de|subtarefa|sem descrição|na fila/);
  });
});

describe('cards as a list', () => {
  it('on a narrower screen the cards open as a table named by the project', async () => {
    stubViewportNarrowerThan('lg', 'panel');
    renderWork({ work: () => Promise.resolve(collected()) });
    const table = await screen.findByRole('table', { name: 'Tarefas de Shop' });
    expect(screen.getByRole('radio', { name: 'Lista' })).toBeChecked();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => /SHOP-\d/.exec(row.textContent)?.[0])).toEqual([
      'SHOP-3',
      'SHOP-2',
      'SHOP-9',
    ]);
    expect(rows[1]).toHaveTextContent('development');
  });

  it('on a phone each row keeps its key, its state and its controls, without sideways columns', async () => {
    stubViewportNarrowerThan('md', 'shell', 'lg', 'panel');
    renderWork({ work: () => Promise.resolve(collected()) });
    const table = await screen.findByRole('table', { name: 'Tarefas de Shop' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(2);
    const row = within(table)
      .getAllByRole('row')
      .find((line) => line.textContent.includes('SHOP-3'));
    expect(row).toHaveTextContent('ready to start');
    expect(within(row!).getByRole('link', { name: 'SHOP-3' })).toBeVisible();
    expect(within(row!).getByRole('button', { name: 'Opções de SHOP-3' })).toBeVisible();
  });

  it('the key links to the card outside the panel, and a card without address is text', async () => {
    const { user } = renderWork({ work: () => Promise.resolve(collected()) });
    await user.click(await screen.findByRole('radio', { name: 'Lista' }));
    const table = screen.getByRole('table', { name: 'Tarefas de Shop' });
    const link = within(table).getByRole('link', { name: 'SHOP-3' });
    expect(link).toHaveAttribute('href', 'https://example.test/t/SHOP-3');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(table).queryByRole('link', { name: 'SHOP-9' })).toBeNull();
    expect(within(table).getByText('SHOP-9')).toBeVisible();
  });

  it('an address that is not a web address never becomes a link', async () => {
    const { user } = renderWork({
      work: () =>
        Promise.resolve(collected({ items: [card('SHOP-2', { url: 'javascript:alert(1)' })] })),
    });
    await user.click(await screen.findByRole('radio', { name: 'Lista' }));
    expect(screen.queryByRole('link', { name: 'SHOP-2' })).toBeNull();
  });

  it('the choice between list and board is kept for the next visit', async () => {
    const { user } = renderWork({ work: () => Promise.resolve(collected()) });
    await user.click(await screen.findByRole('radio', { name: 'Lista' }));
    expect(window.localStorage.getItem('crowd-control:work-presentation')).toBe('list');
  });

  it('a kept choice wins over the width of the screen', async () => {
    window.localStorage.setItem('crowd-control:work-presentation', 'list');
    renderWork({ work: () => Promise.resolve(collected()) });
    expect(await screen.findByRole('table', { name: 'Tarefas de Shop' })).toBeInTheDocument();
  });
});

describe('open reviews', () => {
  it('each review shows its number, title as a link, branch, draft, pipeline and my role', async () => {
    renderWork({ work: () => Promise.resolve(collected()) });
    const reviews = await screen.findByRole('region', { name: 'Revisões abertas de Shop' });
    const [draft, toReview] = within(reviews).getAllByRole('listitem');
    expect(draft).toHaveTextContent('#12');
    expect(draft).toHaveTextContent('feat/branch-12');
    expect(draft).toHaveTextContent('Rascunho');
    expect(draft).toHaveTextContent('pipeline verde');
    expect(draft).not.toHaveTextContent('Você revisa');
    expect(within(reviews).getByRole('link', { name: 'feat: supplier form' })).toHaveAttribute(
      'href',
      'https://example.test/r/12',
    );
    expect(toReview).toHaveTextContent('Você revisa');
    expect(toReview).toHaveTextContent('pipeline rodando');
    expect(toReview).not.toHaveTextContent('Rascunho');
  });

  it('a pipeline word the panel does not know shows as it came', async () => {
    renderWork({
      work: () => Promise.resolve(collected({ reviews: [review(4, { pipeline: 'manual' })] })),
    });
    const reviews = await screen.findByRole('region', { name: 'Revisões abertas de Shop' });
    expect(within(reviews).getByText('manual')).toBeVisible();
  });

  it('no open review says so', async () => {
    renderWork({ work: () => Promise.resolve(collected({ reviews: [] })) });
    expect(await screen.findByText('Nenhuma revisão aberta.')).toBeVisible();
  });
});

describe('handing a card to an agent', () => {
  it.each(['Lista', 'Quadro'])(
    'in %s, the button opens a request for that project with the key, title and address',
    async (presentation) => {
      const { actions, user } = renderWork({ work: () => Promise.resolve(collected()) });
      await user.click(await screen.findByRole('radio', { name: presentation }));
      await user.click(screen.getByRole('button', { name: 'Pedir a um agente: SHOP-3' }));
      expect(actions.openRequestDialog).toHaveBeenCalledWith({
        projectId: 'p1',
        text: 'SHOP-3 — Title of SHOP-3\nhttps://example.test/t/SHOP-3',
      });
    },
  );

  it('the actions of the project replace the default one, and the rest are in the menu of the card', async () => {
    const { actions, user } = renderWork({
      work: () => Promise.resolve(collected()),
      workActions: () =>
        Promise.resolve({
          declared: true,
          problems: [],
          actions: [
            { label: 'Implementar', icon: 'build', request: '/implement {key}', to: 'new_session' },
            { label: 'Revisar', icon: 'review', request: '/review {url}', to: 'project_agent' },
          ],
        }),
    });
    await user.click(await screen.findByRole('button', { name: 'Implementar: SHOP-3' }));
    expect(actions.openRequestDialog).toHaveBeenLastCalledWith({
      projectId: 'p1',
      text: '/implement SHOP-3',
      inNewSession: true,
    });
    expect(screen.queryByRole('button', { name: 'Pedir a um agente: SHOP-3' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Opções de SHOP-3' }));
    await user.click(screen.getByRole('menuitem', { name: 'Revisar' }));
    expect(actions.openRequestDialog).toHaveBeenLastCalledWith({
      projectId: 'p1',
      text: '/review https://example.test/t/SHOP-3',
      inNewSession: false,
    });
  });

  it('what the panel did not understand in the file of the project is said, with its position', async () => {
    renderWork({
      work: () => Promise.resolve(collected()),
      workActions: () =>
        Promise.resolve({
          declared: true,
          actions: [],
          problems: [
            { code: 'invalid_action', position: 2, detail: 'request: required' },
            { code: 'unknown_icon', position: 3, detail: 'rocket' },
            { code: 'too_many_actions', position: null, detail: '20' },
          ],
        }),
    });
    expect(await screen.findByText('Ação 2: request: required')).toBeVisible();
    expect(
      screen.getByText('Ação 3: o ícone "rocket" não existe. Ficou o ícone padrão.'),
    ).toBeVisible();
    expect(screen.getByText(/O arquivo tem 20 ações/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Pedir a um agente: SHOP-3' })).toBeVisible();
  });

  it('a file that cannot be read says why', async () => {
    renderWork({
      work: () => Promise.resolve(collected()),
      workActions: () =>
        Promise.resolve({
          declared: true,
          actions: [],
          problems: [{ code: 'not_readable', position: null, detail: 'Unexpected end' }],
        }),
    });
    expect(await screen.findByText('Não deu para ler o arquivo: Unexpected end')).toBeVisible();
  });

  it('a card without address goes with its key and title only', async () => {
    const { actions, user } = renderWork({ work: () => Promise.resolve(collected()) });
    await user.click(await screen.findByRole('button', { name: 'Pedir a um agente: SHOP-9' }));
    expect(actions.openRequestDialog).toHaveBeenCalledWith({
      projectId: 'p1',
      text: 'SHOP-9 — Title of SHOP-9',
    });
  });
});

describe('the detail of a card', () => {
  it.each(['Lista', 'Quadro'])('in %s, the title of a card leads to its page', async (mode) => {
    const { user } = renderWork({ work: () => Promise.resolve(collected()) });
    await user.click(await screen.findByRole('radio', { name: mode }));
    expect(screen.getByRole('link', { name: 'Title of SHOP-3' })).toHaveAttribute(
      'href',
      '/projects/p1/work/SHOP-3',
    );
  });
});

describe('tasks on the home page', () => {
  function renderSummary(work: ApiClient['work']) {
    renderWithPanel(<WorkSummary />, { client: fakeClient({ work }), store: shopStore() });
  }

  it('says how many cards the last collection of each project has, and leads to the page', async () => {
    renderSummary(() => Promise.resolve(collected()));
    const region = await screen.findByRole('region', { name: 'Tarefas' });
    expect(within(region).getByRole('link', { name: 'Shop: 3 cards' })).toHaveAttribute(
      'href',
      '/work',
    );
  });

  it('with no collection yet the region is not there', async () => {
    const work = vi.fn<ApiClient['work']>().mockResolvedValue({ available: true, snapshot: null });
    renderSummary(work);
    await waitFor(() => {
      expect(work).toHaveBeenCalled();
    });
    expect(screen.queryByRole('region', { name: 'Tarefas' })).toBeNull();
  });
});
